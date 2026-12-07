//! The price import without files to choose (D17): the three files Cardmarket publishes every day
//! are downloaded from its public catalogue, then imported as if the user had chosen them.
//!
//! They go to a folder of their own in the system's temporary directory, removed when the import
//! ends whatever its outcome: nothing is written to `~/.ygo` but the new snapshot. Until the
//! prices are written the import can be stopped — the downloads are thrown away and the current
//! prices stay; once writing starts it runs to the end in one transaction.

use std::path::{Path, PathBuf};
use std::sync::Arc;

use crate::database::upstream::Http;
use crate::imports::job::{self, ImportJob, Job, Stop};
use crate::prices::import;
use crate::vocabulary::{ImportKind, ImportStage};
use crate::{AppResult, Core};

/// The three files, in the order they are fetched, by their path under the catalogue.
const FILES: [&str; 3] = [
    "productList/products_nonsingles_3.json",
    "productList/products_singles_3.json",
    "priceGuide/price_guide_3.json",
];

pub fn start(core: &Core) -> AppResult<ImportJob> {
    let job = Job::new(
        ImportKind::PRICES,
        None,
        None,
        None,
        false,
        &[
            ImportStage::DOWNLOAD,
            ImportStage::EXPANSIONS,
            ImportStage::PRODUCTS,
            ImportStage::PRICES,
        ],
        core.imports.sink(),
    );
    let db = core.db_handle();
    let upstream = core.upstream().clone();
    let folder = std::env::temp_dir().join(format!("ygo-prices-{}", job.id()));
    let leftovers = folder.clone();
    job::spawn(
        Arc::clone(&job),
        Arc::clone(&core.imports.prices),
        move |job| {
            let http = Http::new(upstream).map_err(Stop::Failed)?;
            let [sealed, singles, guide] = download(&http, &folder, job)?;
            import::run(&db, job, &guide, &singles, &sealed)
        },
        move || {
            let _ = std::fs::remove_dir_all(&leftovers);
        },
    )?;
    core.imports.jobs.add(Arc::clone(&job));
    Ok(job.snapshot())
}

fn download(http: &Http, folder: &Path, job: &Job) -> Result<[PathBuf; 3], Stop> {
    job.begin(ImportStage::DOWNLOAD);
    job.total(ImportStage::DOWNLOAD, FILES.len() as u32);
    std::fs::create_dir_all(folder)
        .map_err(|e| Stop::Failed(format!("Cannot create {}: {e}", folder.display())))?;
    let base = http.upstream().prices_url.trim_end_matches('/').to_owned();
    let mut paths = Vec::with_capacity(FILES.len());
    let mut kilobytes = 0u64;
    for file in FILES {
        job.checkpoint()?;
        let url = format!("{base}/{file}");
        let dest = folder.join(file.rsplit('/').next().unwrap_or(file));
        let written = http
            .download(&url, &dest, || !job.is_cancel_requested())
            .map_err(Stop::Failed)?
            .ok_or(Stop::Cancelled)?;
        kilobytes += written / 1024;
        job.tally(ImportStage::DOWNLOAD, "files", 1);
        paths.push(dest);
    }
    job.count(
        ImportStage::DOWNLOAD,
        "megabytes",
        (kilobytes / 1024) as u32,
    );
    job.checkpoint()?;
    Ok(paths
        .try_into()
        .unwrap_or_else(|_| unreachable!("three files")))
}
