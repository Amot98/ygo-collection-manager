//! The Database import: `SETS → CARDS → TRANSLATIONS → IMAGES` over what the scope selects, or
//! `BANLIST` alone, or `GENESYS` (the Genesys point list) alone. One pipeline rather than one import per source, because the sources depend
//! on each other: a printing is filed under a set, a translation merges into a card, artwork is
//! fetched for the cards placed.
//!
//! Every stage is idempotent — sets upserted, printings insert-only, cards rewritten without
//! losing their translations, translations merged by language, artwork skipped when cached — so
//! a run stopped or failed anywhere is repaired by running it again. `force` (a set or a card
//! only) replaces printings and translations and downloads artwork again: the one way to drop
//! what upstream has withdrawn.

use std::collections::{BTreeMap, BTreeSet, HashSet};
use std::path::PathBuf;
use std::sync::Arc;

use serde::{Deserialize, Serialize};
use specta::Type;

use crate::database::model::{CardRow, PrintingKey, limit, printings_by_set, translations};
use crate::database::store::{self, SET_CODE_MAX};
use crate::database::upstream::{Http, Upstream, UpstreamCard, UpstreamSet};
use crate::decks;
use crate::error::{AppError, AppResult, ErrorCode, FieldError};
use crate::images;
use crate::imports::job::{self, ImportJob, Job, Stop};
use crate::storage::Db;
use crate::vocabulary::{ImportKind, ImportScope, ImportStage, ImportStatus};
use crate::{Core, timestamp};

const CARD_BATCH: usize = 500;
const TRANSLATION_BATCH: usize = 500;
const TRANSLATION_THREADS: usize = 8;
const IMAGE_THREADS: usize = 6;

#[derive(Debug, Clone, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct DatabaseImportRequest {
    pub scope: ImportScope,
    /// Required for `SET`: 2–8 letters or digits.
    pub set_code: Option<String>,
    /// Required for `CARD`.
    pub passcode: Option<u32>,
    /// Only for `SET` and `CARD`.
    #[serde(default)]
    pub force: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct DatabaseStatus {
    pub sets: u32,
    pub cards: u32,
    /// The last whole-Database run that reached its end.
    pub last_full_import_at: Option<String>,
    pub last_full_import_duration_ms: Option<u32>,
    /// When the Genesys point list was last imported; `None`: never, and decks show no points.
    pub genesys_imported_at: Option<String>,
    /// Cards that cost points in Genesys.
    pub genesys_cards: u32,
}

pub fn start(core: &Core, request: DatabaseImportRequest) -> AppResult<ImportJob> {
    let request = validate(request)?;
    let stages: &[ImportStage] = if request.scope == ImportScope::BANLIST {
        &[ImportStage::BANLIST]
    } else if request.scope == ImportScope::GENESYS {
        &[ImportStage::GENESYS]
    } else {
        &[
            ImportStage::SETS,
            ImportStage::CARDS,
            ImportStage::TRANSLATIONS,
            ImportStage::IMAGES,
        ]
    };
    let job = Job::new(
        ImportKind::DATABASE,
        Some(request.scope),
        request.set_code.clone(),
        request.passcode,
        request.force,
        stages,
        core.imports.sink(),
    );
    let run = Run {
        db: core.db_handle(),
        upstream: core.upstream().clone(),
        images: core.home().images_dir(),
        request,
    };
    job::spawn(
        Arc::clone(&job),
        Arc::clone(&core.imports.database),
        move |job| {
            // The Genesys point list has no bearing on the Advanced format's banlist.
            if run.request.scope == ImportScope::GENESYS {
                return run.pipeline(job);
            }
            let before = run.db.read(decks::banlist_issues)?;
            let outcome = run.pipeline(job);
            if let Ok(after) = run.db.read(decks::banlist_issues) {
                job.affected_decks(decks::newly_illegal(&before, after));
            }
            outcome
        },
        || {},
    )?;
    core.imports.jobs.add(Arc::clone(&job));
    Ok(job.snapshot())
}

/// Asks a running import to stop at its next checkpoint. A Database import stops between sets,
/// card batches, printings of a set and single downloads, and keeps what it wrote. A price import
/// stops between downloads and between stages, the current prices untouched; once it has begun
/// writing its prices (the `PRICES` stage), the stop is refused: the write is one transaction.
pub fn cancel(core: &Core, id: &str) -> AppResult<ImportJob> {
    let job = core.imports.jobs.find(id)?;
    let writing_prices = job.kind() == ImportKind::PRICES
        && job
            .snapshot()
            .stages
            .iter()
            .any(|s| s.stage == ImportStage::PRICES && s.status == ImportStatus::RUNNING);
    if writing_prices {
        return Err(AppError::new(
            ErrorCode::ImportNotCancellable,
            "The prices are being written; this import can no longer be stopped",
        ));
    }
    if !job.is_finished() {
        job.request_cancel();
    }
    Ok(job.snapshot())
}

pub fn jobs(core: &Core, kind: Option<ImportKind>) -> Vec<ImportJob> {
    core.imports.jobs.list(kind)
}

pub fn status(db: &Db) -> AppResult<DatabaseStatus> {
    db.read(|conn| {
        let (sets, cards, genesys_cards) = conn.query_row(
            "select (select count(*) from sets), (select count(*) from cards),
                    (select count(*) from genesys_points)",
            [],
            |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
        )?;
        let last: Option<(String, Option<u32>)> =
            rusqlite::OptionalExtension::optional(conn.query_row(
                "select completed_at, duration_ms from database_imports where source = 'DATABASE'",
                [],
                |row| Ok((row.get(0)?, row.get(1)?)),
            ))?;
        Ok(DatabaseStatus {
            sets,
            cards,
            last_full_import_at: last.as_ref().map(|(at, _)| at.clone()),
            last_full_import_duration_ms: last.and_then(|(_, d)| d),
            genesys_imported_at: store::genesys_imported_at(conn)?,
            genesys_cards,
        })
    })
}

fn validate(mut request: DatabaseImportRequest) -> AppResult<DatabaseImportRequest> {
    let mut errors = Vec::new();
    request.set_code = request
        .set_code
        .map(|c| c.trim().to_uppercase())
        .filter(|c| !c.is_empty());
    match request.scope {
        ImportScope::SET => match &request.set_code {
            None => errors.push(FieldError::new("setCode", "required")),
            Some(code)
                if !(2..=SET_CODE_MAX).contains(&code.len())
                    || !code.chars().all(|c| c.is_ascii_alphanumeric()) =>
            {
                errors.push(FieldError::new("setCode", "invalid").with_value(code.clone()))
            }
            Some(_) => {}
        },
        ImportScope::CARD if request.passcode.is_none_or(|p| p == 0) => {
            errors.push(FieldError::new("passcode", "required"))
        }
        _ => {}
    }
    if request.force && !matches!(request.scope, ImportScope::SET | ImportScope::CARD) {
        errors.push(FieldError::new("force", "only_for_set_or_card"));
    }
    if request.scope != ImportScope::SET {
        request.set_code = None;
    }
    if request.scope != ImportScope::CARD {
        request.passcode = None;
    }
    if errors.is_empty() {
        Ok(request)
    } else {
        Err(AppError::validation("Invalid import request").with_fields(errors))
    }
}

/// Everything the import thread needs, owned.
struct Run {
    db: Arc<Db>,
    upstream: Upstream,
    images: PathBuf,
    request: DatabaseImportRequest,
}

impl Run {
    fn pipeline(&self, job: &Job) -> Result<(), Stop> {
        let started = std::time::Instant::now();
        let http = Http::new(self.upstream.clone()).map_err(Stop::Failed)?;
        if self.request.scope == ImportScope::BANLIST {
            return self.banlist(job, &http);
        }
        if self.request.scope == ImportScope::GENESYS {
            return self.genesys(job, &http);
        }

        job.begin(ImportStage::SETS);
        let listing = http.sets().map_err(Stop::Failed)?;
        let (sets, chosen_cards) = self.select(&http, listing)?;
        self.import_sets(job, &sets)?;

        job.begin(ImportStage::CARDS);
        let cards: Vec<UpstreamCard> = match self.request.scope {
            ImportScope::DATABASE => http.all_cards().map_err(Stop::Failed)?,
            ImportScope::SET => self.cards_of_sets(&http, &sets)?,
            _ => chosen_cards,
        };
        let rows: Vec<CardRow> = cards.iter().filter_map(CardRow::from_upstream).collect();
        if rows.is_empty() {
            return Err(Stop::Failed(format!(
                "No card upstream is printed in set '{}'",
                self.request.set_code.as_deref().unwrap_or_default()
            )));
        }
        self.import_cards(job, &rows, &cards, &sets)?;
        let passcodes: Vec<u32> = rows.iter().map(|c| c.passcode).collect();

        job.begin(ImportStage::TRANSLATIONS);
        if self.request.scope == ImportScope::DATABASE {
            self.all_translations(job, &http, &passcodes)?;
        } else {
            self.each_translation(job, &http, passcodes.clone())?;
        }

        job.begin(ImportStage::IMAGES);
        self.artwork(job, &http, passcodes)?;

        if self.request.scope == ImportScope::DATABASE {
            let duration = started.elapsed().as_millis().min(u128::from(u32::MAX)) as u32;
            self.db.write(|tx| store::record_completion(tx, duration))?;
        }
        Ok(())
    }

    /// The sets in scope, and for a card scope the card itself (its printings say which sets).
    fn select(
        &self,
        http: &Http,
        listing: Vec<UpstreamSet>,
    ) -> Result<(Vec<UpstreamSet>, Vec<UpstreamCard>), Stop> {
        let code = |s: &UpstreamSet| {
            s.set_code
                .as_deref()
                .map(|c| c.trim().to_uppercase())
                .unwrap_or_default()
        };
        match self.request.scope {
            ImportScope::SET => {
                let wanted = self.request.set_code.clone().unwrap_or_default();
                let sets: Vec<UpstreamSet> =
                    listing.into_iter().filter(|s| code(s) == wanted).collect();
                if sets.is_empty() {
                    return Err(Stop::Failed(format!(
                        "No set upstream has the code '{wanted}'"
                    )));
                }
                Ok((sets, Vec::new()))
            }
            ImportScope::CARD => {
                let passcode = self.request.passcode.unwrap_or_default();
                let cards: Vec<UpstreamCard> = http
                    .card(passcode)
                    .map_err(Stop::Failed)?
                    .into_iter()
                    .filter(|c| c.id.is_some())
                    .collect();
                if cards.is_empty() {
                    return Err(Stop::Failed(format!(
                        "No card upstream has the passcode {passcode}"
                    )));
                }
                let codes: BTreeSet<String> = printings_by_set(&cards).into_keys().collect();
                Ok((
                    listing
                        .into_iter()
                        .filter(|s| codes.contains(&code(s)))
                        .collect(),
                    cards,
                ))
            }
            _ => Ok((listing, Vec::new())),
        }
    }

    fn import_sets(&self, job: &Job, sets: &[UpstreamSet]) -> Result<(), Stop> {
        let sets = main_sets(sets);
        job.total(ImportStage::SETS, sets.len() as u32);
        for set in sets {
            job.checkpoint()?;
            let code = set
                .set_code
                .as_deref()
                .map(|c| c.trim().to_uppercase())
                .unwrap_or_default();
            let name = set.set_name.as_deref().map(str::trim).unwrap_or_default();
            if code.is_empty() || code.len() > SET_CODE_MAX || name.is_empty() {
                job.tally(ImportStage::SETS, "unchanged", 1);
                continue;
            }
            let release = set.tcg_date.as_deref().and_then(release_date);
            match self.db.write(|tx| {
                store::upsert_set(
                    tx,
                    &code,
                    name,
                    set.num_of_cards.unwrap_or(0),
                    release.as_deref(),
                )
            }) {
                Ok(true) => job.tally(ImportStage::SETS, "written", 1),
                Ok(false) => job.tally(ImportStage::SETS, "unchanged", 1),
                Err(error) => {
                    tracing::warn!(%error, %code, "set not imported");
                    job.tally(ImportStage::SETS, "failed", 1);
                }
            }
        }
        Ok(())
    }

    /// Upstream filters by set *name*, and one code can be listed under several names: ask once
    /// per name, keep each card once.
    fn cards_of_sets(&self, http: &Http, sets: &[UpstreamSet]) -> Result<Vec<UpstreamCard>, Stop> {
        let names: BTreeSet<&str> = sets.iter().filter_map(|s| s.set_name.as_deref()).collect();
        let mut seen = HashSet::new();
        let mut cards = Vec::new();
        for name in names {
            for card in http.cards_of_set(name).map_err(Stop::Failed)? {
                if let Some(id) = card.id
                    && seen.insert(id)
                {
                    cards.push(card);
                }
            }
        }
        Ok(cards)
    }

    fn import_cards(
        &self,
        job: &Job,
        rows: &[CardRow],
        cards: &[UpstreamCard],
        sets: &[UpstreamSet],
    ) -> Result<(), Stop> {
        let codes: BTreeSet<String> = sets
            .iter()
            .filter_map(|s| s.set_code.as_deref())
            .map(|c| c.trim().to_uppercase())
            .collect();
        let mut printings = printings_by_set(cards);
        printings.retain(|code, _| codes.contains(code));
        // Only printings of cards that were kept: a skipped card (« ??? », Rush Duel) has none.
        let kept: HashSet<u32> = rows.iter().map(|r| r.passcode).collect();
        for keys in printings.values_mut() {
            keys.retain(|k| kept.contains(&k.passcode));
        }
        printings.retain(|_, keys| !keys.is_empty());
        job.total(ImportStage::CARDS, (rows.len() + printings.len()) as u32);

        for batch in rows.chunks(CARD_BATCH) {
            job.checkpoint()?;
            if let Err(error) = self.db.write(|tx| store::upsert_cards(tx, batch)) {
                job.count(ImportStage::CARDS, "failed", batch.len() as u32);
                return Err(Stop::Failed(format!(
                    "Writing {} cards failed: {}",
                    batch.len(),
                    error.message
                )));
            }
            job.tally(ImportStage::CARDS, "indexed", batch.len() as u32);
        }

        for (code, keys) in &printings {
            job.checkpoint()?;
            self.write_printings(job, code, keys);
            job.advance(ImportStage::CARDS, 1);
        }
        Ok(())
    }

    fn write_printings(&self, job: &Job, code: &str, keys: &[PrintingKey]) {
        let outcome = if self.request.force {
            self.db
                .write(|tx| store::replace_printings(tx, code, keys, self.request.passcode))
                .map(|(removed, inserted)| {
                    job.count(ImportStage::CARDS, "removedPrintings", removed);
                    job.count(ImportStage::CARDS, "printings", inserted);
                })
        } else {
            self.db
                .write(|tx| store::insert_printings(tx, code, keys))
                .map(|inserted| {
                    job.count(ImportStage::CARDS, "printings", inserted);
                    job.count(
                        ImportStage::CARDS,
                        "knownPrintings",
                        keys.len() as u32 - inserted,
                    );
                })
        };
        if let Err(error) = outcome {
            tracing::warn!(%error, %code, "printings not imported");
            job.count(ImportStage::CARDS, "failedPrintings", keys.len() as u32);
        }
    }

    /// The whole-Database path: one ~110 MB aggregate, streamed, rather than one request per
    /// card. Only cards the Database holds are written.
    fn all_translations(&self, job: &Job, http: &Http, passcodes: &[u32]) -> Result<(), Stop> {
        job.total(ImportStage::TRANSLATIONS, passcodes.len() as u32);
        let mut untouched: HashSet<u32> = passcodes.iter().copied().collect();
        let mut batch: Vec<(u32, BTreeMap<String, crate::database::model::Translation>)> =
            Vec::new();
        let mut failure: Option<Stop> = None;
        let flush = |batch: &mut Vec<_>| self.write_translations(job, std::mem::take(batch));

        http.each_translation(|card| {
            if job.is_cancel_requested() {
                failure = Some(Stop::Cancelled);
                return false;
            }
            let Some(passcode) = card.password.filter(|p| untouched.remove(p)) else {
                return true;
            };
            let translated = translations(&card);
            if translated.is_empty() {
                job.tally(ImportStage::TRANSLATIONS, "untranslated", 1);
            } else {
                batch.push((passcode, translated));
                if batch.len() >= TRANSLATION_BATCH {
                    flush(&mut batch);
                }
            }
            true
        })
        .map_err(Stop::Failed)?;
        if let Some(stop) = failure {
            return Err(stop);
        }
        flush(&mut batch);
        job.tally(
            ImportStage::TRANSLATIONS,
            "untranslated",
            untouched.len() as u32,
        );
        Ok(())
    }

    fn write_translations(
        &self,
        job: &Job,
        batch: Vec<(u32, BTreeMap<String, crate::database::model::Translation>)>,
    ) {
        if batch.is_empty() {
            return;
        }
        let written = self.db.write(|tx| {
            let mut counts = (0u32, 0u32);
            for (passcode, translated) in &batch {
                if store::merge_translations(tx, *passcode, translated)? {
                    counts.0 += 1;
                } else {
                    counts.1 += 1;
                }
            }
            Ok(counts)
        });
        match written {
            Ok((translated, untranslated)) => {
                job.tally(ImportStage::TRANSLATIONS, "translated", translated);
                job.tally(ImportStage::TRANSLATIONS, "untranslated", untranslated);
            }
            Err(error) => {
                tracing::warn!(%error, "translations not written");
                job.tally(ImportStage::TRANSLATIONS, "failed", batch.len() as u32);
            }
        }
    }

    /// One file per card, in parallel: the path for a set or a single card.
    fn each_translation(&self, job: &Job, http: &Http, passcodes: Vec<u32>) -> Result<(), Stop> {
        job.total(ImportStage::TRANSLATIONS, passcodes.len() as u32);
        job::fan_out(job, passcodes, TRANSLATION_THREADS, |passcode| {
            let outcome = http
                .translation(passcode)
                .map_err(AppError::internal)
                .and_then(|card| {
                    let translated = card.as_ref().map(translations).unwrap_or_default();
                    self.db.write(|tx| {
                        if self.request.force {
                            Ok(store::replace_translations(tx, passcode, &translated)?
                                && !translated.is_empty())
                        } else if translated.is_empty() {
                            Ok(false)
                        } else {
                            store::merge_translations(tx, passcode, &translated)
                        }
                    })
                });
            match outcome {
                Ok(true) => job.tally(ImportStage::TRANSLATIONS, "translated", 1),
                Ok(false) => job.tally(ImportStage::TRANSLATIONS, "untranslated", 1),
                Err(error) => {
                    tracing::warn!(error = %error.message, passcode, "no translation");
                    job.tally(ImportStage::TRANSLATIONS, "failed", 1);
                }
            }
        })
    }

    fn artwork(&self, job: &Job, http: &Http, passcodes: Vec<u32>) -> Result<(), Stop> {
        job.total(ImportStage::IMAGES, passcodes.len() as u32);
        job::fan_out(
            job,
            passcodes,
            IMAGE_THREADS,
            |passcode| match images::fetch(http, &self.images, passcode, self.request.force) {
                Ok(images::Fetched::Downloaded) => job.tally(ImportStage::IMAGES, "downloaded", 1),
                Ok(images::Fetched::Cached) => job.tally(ImportStage::IMAGES, "cached", 1),
                Err(error) => {
                    tracing::debug!(%error, "no artwork");
                    job.tally(ImportStage::IMAGES, "missing", 1);
                }
            },
        )
    }

    /// Re-reads the TCG banlist and updates every card whose position changed — including cards
    /// that left the list, which go back to unlimited.
    fn banlist(&self, job: &Job, http: &Http) -> Result<(), Stop> {
        job.begin(ImportStage::BANLIST);
        let listed: BTreeMap<u32, u8> = http
            .banlist()
            .map_err(Stop::Failed)?
            .iter()
            .filter_map(|c| Some((c.id?, limit(c))))
            .collect();
        let mut candidates = self.db.read(store::restricted)?;
        let mut unknown = 0;
        for &passcode in listed.keys() {
            match self.db.read(|conn| store::limit_of(conn, passcode))? {
                Some(current) => {
                    candidates.insert(passcode, current);
                }
                None => unknown += 1,
            }
        }
        job.total(ImportStage::BANLIST, candidates.len() as u32);
        job.count(ImportStage::BANLIST, "unknown", unknown);
        job.checkpoint()?;
        let changed = self.db.write(|tx| {
            let mut changed = 0;
            for (&passcode, &current) in &candidates {
                let wanted = listed
                    .get(&passcode)
                    .copied()
                    .unwrap_or(crate::database::model::UNLIMITED);
                if wanted != current {
                    store::set_limit(tx, passcode, wanted)?;
                    changed += 1;
                }
            }
            Ok(changed)
        })?;
        job.tally(ImportStage::BANLIST, "changed", changed);
        let unchanged = candidates.len() as u32 - changed;
        if unchanged > 0 {
            job.tally(ImportStage::BANLIST, "unchanged", unchanged);
        }
        Ok(())
    }
}

impl Run {
    /// Replaces the Genesys point list with upstream's, matched by passcode, and records which
    /// cards are Pendulum monsters (Genesys forbids them all). Listed cards the Database does not
    /// hold yet are kept, and counted as `unknown`: they apply once the Database has them.
    fn genesys(&self, job: &Job, http: &Http) -> Result<(), Stop> {
        job.begin(ImportStage::GENESYS);
        let cards = http.genesys().map_err(Stop::Failed)?;
        let mut points = BTreeMap::new();
        let mut pendulums = Vec::new();
        for card in &cards {
            let Some(passcode) = card.id else { continue };
            if card
                .frame_type
                .as_deref()
                .is_some_and(|f| f.ends_with("_pendulum"))
            {
                pendulums.push(passcode);
            }
            let cost = card
                .misc_info
                .iter()
                .flatten()
                .find_map(|m| m.genesys_points)
                .unwrap_or(0);
            if cost > 0 {
                points.insert(passcode, cost);
            }
        }
        job.total(ImportStage::GENESYS, points.len() as u32);
        job.checkpoint()?;
        let unknown = self
            .db
            .write(|tx| store::replace_genesys(tx, &points, &pendulums))?;
        job.tally(
            ImportStage::GENESYS,
            "listed",
            points.len() as u32 - unknown,
        );
        job.tally(ImportStage::GENESYS, "unknown", unknown);
        Ok(())
    }
}

/// `2002-03-08` → midnight UTC that day; anything else is no date.
/// One entry per set code. Upstream lists several sets under one code (`SDY` is both « Starter
/// Deck: Yugi » and a one-card promotion, `LOB` its 25th anniversary reprint), and the code's
/// printings are all of them: the code is named after the one with the most cards, then the
/// earliest, then the first listed, never after whichever comes last.
fn main_sets(sets: &[UpstreamSet]) -> Vec<&UpstreamSet> {
    let code = |s: &UpstreamSet| {
        s.set_code
            .as_deref()
            .map(|c| c.trim().to_uppercase())
            .unwrap_or_default()
    };
    let date = |s: &UpstreamSet| s.tcg_date.as_deref().and_then(release_date);
    let mut order: Vec<String> = Vec::new();
    let mut chosen: BTreeMap<String, &UpstreamSet> = BTreeMap::new();
    for set in sets {
        let key = code(set);
        match chosen.get(&key) {
            None => {
                order.push(key.clone());
                chosen.insert(key, set);
            }
            Some(current) => {
                let larger = set.num_of_cards.unwrap_or(0) > current.num_of_cards.unwrap_or(0);
                let earlier = set.num_of_cards.unwrap_or(0) == current.num_of_cards.unwrap_or(0)
                    && match (date(set), date(current)) {
                        (Some(a), Some(b)) => a < b,
                        (Some(_), None) => true,
                        _ => false,
                    };
                if larger || earlier {
                    chosen.insert(key, set);
                }
            }
        }
    }
    order.into_iter().map(|key| chosen[&key]).collect()
}

fn release_date(date: &str) -> Option<String> {
    let format = time::macros::format_description!("[year]-[month]-[day]");
    let date = time::Date::parse(date.trim(), &format).ok()?;
    Some(timestamp(date.with_time(time::Time::MIDNIGHT).assume_utc()))
}
