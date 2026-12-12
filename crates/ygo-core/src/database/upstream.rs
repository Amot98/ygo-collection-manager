//! Upstream sources of the Database and how they are read: YGOPRODeck (sets, cards, banlist,
//! Genesys points, artwork) and YAML Yugi (translations). Wire models mirror only what is used.
//!
//! Every call has an explicit timeout and every body a size cap: a
//! folder in the user's home is not a place to stream an unbounded response into.

use std::collections::HashMap;
use std::fs::File;
use std::io::{BufReader, Read, Write};
use std::path::Path;
use std::time::Duration;

use reqwest::StatusCode;
use reqwest::blocking::Client;
use serde::Deserialize;
use serde::de::{DeserializeOwned, SeqAccess, Visitor};

/// Where the Database comes from. Overridable so tests can point at a local server.
#[derive(Debug, Clone)]
pub struct Upstream {
    pub cards_url: String,
    pub sets_url: String,
    /// `{file}` is replaced by the zero-padded passcode.
    pub translation_url: String,
    pub translations_url: String,
    /// `{passcode}.jpg` is appended.
    pub images_url: String,
    /// Cardmarket's public catalogue: `/priceGuide/price_guide_3.json` and
    /// `/productList/products_{singles,nonsingles}_3.json` are appended (3 is Yu-Gi-Oh!).
    pub prices_url: String,
    /// Konami's European deck sheets: the PDF's file name is appended.
    pub deck_sheets_url: String,
}

impl Default for Upstream {
    fn default() -> Self {
        Self {
            cards_url: "https://db.ygoprodeck.com/api/v7/cardinfo.php".into(),
            sets_url: "https://db.ygoprodeck.com/api/v7/cardsets.php".into(),
            translation_url:
                "https://cdn.jsdelivr.net/gh/DawnbrandBots/yaml-yugi/data/cards/{file}.json".into(),
            translations_url: "https://dawnbrandbots.github.io/yaml-yugi/cards.json".into(),
            images_url: "https://images.ygoprodeck.com/images/cards/".into(),
            prices_url: "https://downloads.s3.cardmarket.com/productCatalog".into(),
            deck_sheets_url: "https://www.yugioh-card.com/eu/wp-content/uploads/2022/07/".into(),
        }
    }
}

const CONNECT_TIMEOUT: Duration = Duration::from_secs(10);
/// The two large bodies (~50 MB of cards, ~110 MB of translations).
const BULK_TIMEOUT: Duration = Duration::from_secs(10 * 60);
const SMALL_TIMEOUT: Duration = Duration::from_secs(30);
const IMAGE_TIMEOUT: Duration = Duration::from_secs(15);
const MAX_BULK_BYTES: u64 = 512 * 1024 * 1024;
/// One Cardmarket catalogue file (tens of MB today).
const MAX_DOWNLOAD_BYTES: u64 = 256 * 1024 * 1024;
const MAX_SMALL_BYTES: u64 = 16 * 1024 * 1024;
pub const MAX_IMAGE_BYTES: u64 = 5 * 1024 * 1024;
/// A deck sheet (about 150 KB today).
const MAX_SHEET_BYTES: u64 = 8 * 1024 * 1024;
const TRANSLATION_ATTEMPTS: u32 = 3;

#[derive(Debug, Clone, Deserialize)]
pub struct UpstreamCard {
    pub id: Option<u32>,
    pub name: Option<String>,
    pub desc: Option<String>,
    pub monster_desc: Option<String>,
    pub pend_desc: Option<String>,
    #[serde(rename = "frameType")]
    pub frame_type: Option<String>,
    pub race: Option<String>,
    pub attribute: Option<String>,
    pub typeline: Option<Vec<String>>,
    pub atk: Option<i32>,
    pub def: Option<i32>,
    pub level: Option<i32>,
    pub linkval: Option<i32>,
    pub archetype: Option<String>,
    pub banlist_info: Option<BanlistInfo>,
    pub card_sets: Option<Vec<UpstreamPrinting>>,
    /// Sent only when asked for (`misc=yes`).
    pub misc_info: Option<Vec<MiscInfo>>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct MiscInfo {
    /// With `format=genesys`: the card's cost in Genesys, 0 for most cards.
    pub genesys_points: Option<u32>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct BanlistInfo {
    pub ban_tcg: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct UpstreamPrinting {
    pub set_code: Option<String>,
    pub set_rarity: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct UpstreamSet {
    pub set_code: Option<String>,
    pub set_name: Option<String>,
    pub tcg_date: Option<String>,
    pub num_of_cards: Option<u32>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct UpstreamTranslation {
    pub password: Option<u32>,
    #[serde(default)]
    pub name: HashMap<String, Option<String>>,
    #[serde(default)]
    pub text: HashMap<String, Option<String>>,
    #[serde(default)]
    pub pendulum_effect: HashMap<String, Option<String>>,
}

#[derive(Deserialize)]
struct CardsPayload {
    #[serde(default)]
    data: Vec<UpstreamCard>,
}

/// A failed upstream call, as a sentence for the job's error.
pub type UpstreamResult<T> = Result<T, String>;

pub struct Http {
    client: Client,
    upstream: Upstream,
}

impl Http {
    pub fn new(upstream: Upstream) -> UpstreamResult<Self> {
        let client = Client::builder()
            .connect_timeout(CONNECT_TIMEOUT)
            .user_agent(concat!("ygo-desktop/", env!("CARGO_PKG_VERSION")))
            .build()
            .map_err(|e| format!("HTTP client could not start: {e}"))?;
        Ok(Self { client, upstream })
    }

    pub fn upstream(&self) -> &Upstream {
        &self.upstream
    }

    pub fn sets(&self) -> UpstreamResult<Vec<UpstreamSet>> {
        let sets: Vec<UpstreamSet> =
            self.json(&self.upstream.sets_url, &[], SMALL_TIMEOUT, MAX_SMALL_BYTES)?;
        if sets.is_empty() {
            return Err("Upstream returned no sets".into());
        }
        Ok(sets)
    }

    /// The whole Database (~50 MB).
    pub fn all_cards(&self) -> UpstreamResult<Vec<UpstreamCard>> {
        let cards = self.cards(&[], BULK_TIMEOUT, MAX_BULK_BYTES)?;
        if cards.is_empty() {
            return Err("Upstream database returned no data".into());
        }
        Ok(cards)
    }

    /// Cards of a set, by its *name* (upstream filters on names, not codes).
    pub fn cards_of_set(&self, set_name: &str) -> UpstreamResult<Vec<UpstreamCard>> {
        self.cards(&[("cardset", set_name)], SMALL_TIMEOUT, MAX_SMALL_BYTES)
    }

    pub fn card(&self, passcode: u32) -> UpstreamResult<Vec<UpstreamCard>> {
        self.cards(
            &[("id", &passcode.to_string())],
            SMALL_TIMEOUT,
            MAX_SMALL_BYTES,
        )
    }

    pub fn banlist(&self) -> UpstreamResult<Vec<UpstreamCard>> {
        let cards = self.cards(&[("banlist", "tcg")], SMALL_TIMEOUT, MAX_SMALL_BYTES)?;
        if cards.is_empty() {
            return Err("Upstream banlist returned no data".into());
        }
        Ok(cards)
    }

    /// Every card legal in Genesys, each with its points (~25 MB).
    pub fn genesys(&self) -> UpstreamResult<Vec<UpstreamCard>> {
        let cards = self.cards(
            &[("format", "genesys"), ("misc", "yes")],
            BULK_TIMEOUT,
            MAX_BULK_BYTES,
        )?;
        if cards.is_empty() {
            return Err("Upstream Genesys list returned no data".into());
        }
        Ok(cards)
    }

    /// A filter that matches nothing comes back from YGOPRODeck as a 400: no cards, not an error.
    fn cards(
        &self,
        query: &[(&str, &str)],
        timeout: Duration,
        max: u64,
    ) -> UpstreamResult<Vec<UpstreamCard>> {
        match self.get(&self.upstream.cards_url, query, timeout) {
            Ok(response) if response.status() == StatusCode::BAD_REQUEST => Ok(Vec::new()),
            Ok(response) => {
                let response = ok(response)?;
                let payload: CardsPayload = serde_json::from_reader(buffered(response, max))
                    .map_err(|e| format!("Upstream database unreadable: {e}"))?;
                Ok(payload.data)
            }
            Err(e) => Err(e),
        }
    }

    /// Streams the translation aggregate (~110 MB) card by card, never holding it whole.
    pub fn each_translation(
        &self,
        mut each: impl FnMut(UpstreamTranslation) -> bool,
    ) -> UpstreamResult<()> {
        let response = ok(self.get(&self.upstream.translations_url, &[], BULK_TIMEOUT)?)?;
        let mut reader = serde_json::Deserializer::from_reader(buffered(response, MAX_BULK_BYTES));
        serde::Deserializer::deserialize_seq(&mut reader, Each(&mut each))
            .map_err(|e| format!("Translation database unreadable: {e}"))
    }

    /// One card's translations; `None` when YAML Yugi does not carry it. Retried with back-off.
    pub fn translation(&self, passcode: u32) -> UpstreamResult<Option<UpstreamTranslation>> {
        let url = self
            .upstream
            .translation_url
            .replace("{file}", &format!("{passcode:08}"));
        let mut last = String::new();
        for attempt in 0..TRANSLATION_ATTEMPTS {
            if attempt > 0 {
                std::thread::sleep(Duration::from_millis(500 * 2u64.pow(attempt)));
            }
            match self.get(&url, &[], SMALL_TIMEOUT) {
                Ok(response) if response.status() == StatusCode::NOT_FOUND => return Ok(None),
                Ok(response) if response.status().is_success() => {
                    return serde_json::from_reader(buffered(response, MAX_SMALL_BYTES))
                        .map(Some)
                        .map_err(|e| format!("Translation of {passcode} unreadable: {e}"));
                }
                Ok(response) => {
                    last = format!(
                        "Translation source returned {} for {passcode}",
                        response.status()
                    )
                }
                Err(e) => last = e,
            }
        }
        Err(last)
    }

    /// The artwork bytes of a card, at most [`MAX_IMAGE_BYTES`].
    pub fn image(&self, passcode: u32) -> UpstreamResult<Vec<u8>> {
        let url = format!("{}{passcode}.jpg", self.upstream.images_url);
        let response = self
            .client
            .get(&url)
            .timeout(IMAGE_TIMEOUT)
            .send()
            .map_err(|e| format!("Artwork of {passcode} unavailable: {e}"))?;
        let response = ok(response)?;
        let mut bytes = Vec::new();
        Capped::new(response, MAX_IMAGE_BYTES)
            .read_to_end(&mut bytes)
            .map_err(|e| format!("Artwork of {passcode} unreadable: {e}"))?;
        Ok(bytes)
    }

    /// A deck sheet Konami publishes, at most [`MAX_SHEET_BYTES`].
    pub fn deck_sheet(&self, file: &str) -> UpstreamResult<Vec<u8>> {
        let url = format!("{}{file}", self.upstream.deck_sheets_url);
        let response = ok(self.get(&url, &[], SMALL_TIMEOUT)?)?;
        let mut bytes = Vec::new();
        Capped::new(response, MAX_SHEET_BYTES)
            .read_to_end(&mut bytes)
            .map_err(|e| format!("Deck sheet {file} unreadable: {e}"))?;
        Ok(bytes)
    }

    /// Streams `url` into the file `dest`, at most [`MAX_DOWNLOAD_BYTES`]; `keep_going` is asked
    /// between chunks, and `Ok(None)` means it said no. Returns the bytes written.
    pub fn download(
        &self,
        url: &str,
        dest: &Path,
        keep_going: impl Fn() -> bool,
    ) -> UpstreamResult<Option<u64>> {
        let response = ok(self.get(url, &[], BULK_TIMEOUT)?)?;
        let mut body = Capped::new(response, MAX_DOWNLOAD_BYTES);
        let mut file =
            File::create(dest).map_err(|e| format!("Cannot write {}: {e}", dest.display()))?;
        let mut buffer = vec![0u8; 64 * 1024];
        let mut written = 0u64;
        loop {
            if !keep_going() {
                return Ok(None);
            }
            let n = body
                .read(&mut buffer)
                .map_err(|e| format!("Download of {url} interrupted: {e}"))?;
            if n == 0 {
                break;
            }
            file.write_all(&buffer[..n])
                .map_err(|e| format!("Cannot write {}: {e}", dest.display()))?;
            written += n as u64;
        }
        file.flush()
            .map_err(|e| format!("Cannot write {}: {e}", dest.display()))?;
        Ok(Some(written))
    }

    fn json<T: DeserializeOwned>(
        &self,
        url: &str,
        query: &[(&str, &str)],
        timeout: Duration,
        max: u64,
    ) -> UpstreamResult<T> {
        let response = ok(self.get(url, query, timeout)?)?;
        serde_json::from_reader(buffered(response, max))
            .map_err(|e| format!("Upstream answer unreadable: {e}"))
    }

    fn get(
        &self,
        url: &str,
        query: &[(&str, &str)],
        timeout: Duration,
    ) -> UpstreamResult<reqwest::blocking::Response> {
        self.client
            .get(url)
            .query(query)
            .timeout(timeout)
            .send()
            .map_err(|e| format!("Upstream unavailable ({url}): {e}"))
    }
}

fn ok(response: reqwest::blocking::Response) -> UpstreamResult<reqwest::blocking::Response> {
    if response.status().is_success() {
        Ok(response)
    } else {
        Err(format!(
            "Upstream returned {} for {}",
            response.status(),
            response.url()
        ))
    }
}

/// serde_json reads byte by byte: unbuffered, every byte of a 110 MB body would be one call
/// into the HTTP client (the first real import spent nine minutes there).
fn buffered<R: Read>(inner: R, max: u64) -> BufReader<Capped<R>> {
    BufReader::with_capacity(64 * 1024, Capped::new(inner, max))
}

/// Fails the read once more than `left` bytes have come through.
struct Capped<R> {
    inner: R,
    left: u64,
}

impl<R> Capped<R> {
    fn new(inner: R, max: u64) -> Self {
        Self { inner, left: max }
    }
}

impl<R: Read> Read for Capped<R> {
    fn read(&mut self, buf: &mut [u8]) -> std::io::Result<usize> {
        let n = self.inner.read(buf)?;
        self.left = self.left.checked_sub(n as u64).ok_or_else(|| {
            std::io::Error::other(
                "the upstream answer is larger than the size this application accepts",
            )
        })?;
        Ok(n)
    }
}

/// Visits a JSON array element by element; `each` returning `false` stops early.
struct Each<'f, F>(&'f mut F);

impl<'de, F: FnMut(UpstreamTranslation) -> bool> Visitor<'de> for Each<'_, F> {
    type Value = ();

    fn expecting(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str("an array of cards")
    }

    fn visit_seq<A: SeqAccess<'de>>(self, mut seq: A) -> Result<(), A::Error> {
        while let Some(card) = seq.next_element::<UpstreamTranslation>()? {
            if !(self.0)(card) {
                // Drain the rest without keeping it, so the reader ends cleanly.
                while seq.next_element::<serde::de::IgnoredAny>()?.is_some() {}
                break;
            }
        }
        Ok(())
    }
}
