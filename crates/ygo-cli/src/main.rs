//! `ygo-cli`: the core without a window, for scripts. Not shipped to users.
//!
//! ```text
//! YGO_HOME=/tmp/x ygo-cli <command> [arguments…]
//! ```
//!
//! Every command prints its result as JSON on stdout. A refusal prints the `AppError` as JSON on
//! stderr and exits with 2; a usage error exits with 64. JSON arguments use the same shapes as
//! the Tauri commands (app/src/bindings.ts).

mod recognize;

use std::path::PathBuf;
use std::process::ExitCode;

use serde::Serialize;
use serde::de::DeserializeOwned;
use ygo_core::collection::{breakdown, cards, completion, csv, saved_filters, search, value};
use ygo_core::database::{import as database_import, search as database};
use ygo_core::prices::{download as price_download, import as price_import, query as prices};
use ygo_core::vocabulary::{FilterScope, ImportStatus};
use ygo_core::{AppError, Core, Home, decks, history, search_reading, wants};

const USAGE: &str = "usage: ygo-cli <command> [args]
  summary
  search <CollectionQuery json>
  value-history <CollectionFilters json> [q] [ask]    set-completion <CollectionFilters json> [q] [ask]
  breakdown <CollectionFilters json> [q] [ask]   (ask: the search assistant's request)
  add <UpsertCard json>            add-many <UpsertCard[] json>
  update <id> <expectedVersion> <UpsertCard json>
  bulk-update <BulkUpdate json>
  delete <id>                      delete-many <string[] json>
  ownership <number[] json>        archetypes | sets
  import <path> <merge|replace>    export <path>
  history [limit]                  undo | redo | rewind <changeId> | revert <changeId>
  filters <COLLECTION|DATABASE>    save-filter <SaveFilter json>   delete-filter <id>
  database-import <DatabaseImportRequest json>    (waits for the end; progress on stderr)
  database-status | database-sets | database-archetypes
  database-search <DatabaseQuery json>            card <passcode> <en|fr|de|it|es|pt>
  price-import <PriceImportRequest json>           (waits for the end)
  price-download                                   (downloads Cardmarket's three files, imports them; waits)
  card-prices <passcode>   best-prices <number[] json> [setCode]   prices-dump   (latest snapshot)
  price-moves <en|fr|de|it|es|pt>                  (the collection's moves between the two latest snapshots)
  recognize <image|folder>...                      (reads card photos with Windows' OCR; writes nothing)
  scan-dir <folder|off>    scan-check   (one look at the scan folder, then its inbox)   scan-inbox
  decks | deck <id>        wants <en|fr|de|it|es|pt>   add-wants <WantInput[] json>
  read-search <text> [collection|database]          (what the search assistant understands; writes nothing)";

fn main() -> ExitCode {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let Some(command) = args.first() else {
        eprintln!("{USAGE}");
        return ExitCode::from(64);
    };
    let core = match Home::resolve().and_then(Core::open) {
        Ok(core) => core,
        Err(error) => return refused(&error),
    };
    match run(&core, command, &args[1..]) {
        Ok(Ok(json)) => {
            println!("{json}");
            ExitCode::SUCCESS
        }
        Ok(Err(error)) => refused(&error),
        Err(usage) => {
            eprintln!("{usage}\n{USAGE}");
            ExitCode::from(64)
        }
    }
}

fn refused(error: &AppError) -> ExitCode {
    eprintln!(
        "{}",
        serde_json::to_string(error).unwrap_or_else(|_| error.message.clone())
    );
    ExitCode::from(2)
}

/// id_product, passcode, set, version, exact match, trend (cents).
type PriceRow = (u32, u32, String, Option<u32>, bool, Option<u32>);

type Outcome = Result<Result<String, AppError>, String>;

fn run(core: &Core, command: &str, args: &[String]) -> Outcome {
    let db = core.db();
    let arg = |i: usize| {
        args.get(i)
            .cloned()
            .ok_or_else(|| format!("{command}: missing argument {}", i + 1))
    };
    match command {
        "summary" => out(cards::summary(db)),
        "search" => out(search::search(db, json(&arg(0)?)?)),
        "value-history" => out(value::value_history(db, args.get(1).map(String::as_str), args.get(2).map(String::as_str), &json(&arg(0)?)?)),
        "set-completion" => out(completion::set_completion(db, args.get(1).map(String::as_str), args.get(2).map(String::as_str), &json(&arg(0)?)?)),
        "breakdown" => out(breakdown::breakdown(db, args.get(1).map(String::as_str), args.get(2).map(String::as_str), &json(&arg(0)?)?)),
        "add" => out(cards::add_card(db, json(&arg(0)?)?)),
        "add-many" => out(cards::add_cards(db, json(&arg(0)?)?)),
        "update" => {
            let version = arg(1)?
                .parse()
                .map_err(|_| "update: version must be a number".to_owned())?;
            out(cards::update_card(db, &arg(0)?, version, json(&arg(2)?)?))
        }
        "bulk-update" => out(cards::bulk_update(db, json(&arg(0)?)?)),
        "delete" => out(cards::delete_card(db, &arg(0)?)),
        "delete-many" => out(cards::delete_cards(db, json(&arg(0)?)?)),
        "ownership" => out(cards::ownership(db, json(&arg(0)?)?)),
        "archetypes" => out(cards::archetypes(db)),
        "sets" => out(cards::sets(db)),
        "import" => {
            let mode = json(&format!("\"{}\"", arg(1)?))?;
            out(csv::import(db, &PathBuf::from(arg(0)?), mode))
        }
        "export" => out(csv::export(db, &PathBuf::from(arg(0)?))),
        "history" => {
            let limit = args.first().map(|l| l.parse().unwrap_or(0)).unwrap_or(100);
            out(history::history(db, limit))
        }
        "undo" => out(history::undo(db)),
        "redo" => out(history::redo(db)),
        "rewind" => out(history::rewind_to(db, &arg(0)?)),
        "revert" => out(history::revert(db, &arg(0)?)),
        "read-search" => {
            let space = match args.get(1).map(String::as_str) {
                None | Some("collection") => FilterScope::COLLECTION,
                Some("database") => FilterScope::DATABASE,
                Some(other) => return Err(format!("read-search: unknown space {other}")),
            };
            out(search_reading::read_search(db, &arg(0)?, space))
        }
        "filters" => out(saved_filters::list(db, json(&format!("\"{}\"", arg(0)?))?)),
        "save-filter" => out(saved_filters::save(db, json(&arg(0)?)?)),
        "delete-filter" => out(saved_filters::delete(db, &arg(0)?)),
        "database-import" => {
            let started = match database_import::start(core, json(&arg(0)?)?) {
                Ok(job) => job,
                Err(error) => return Ok(Err(error)),
            };
            wait(core, &started.id)
        }
        "price-import" => {
            let started = match price_import::start(core, json(&arg(0)?)?) {
                Ok(job) => job,
                Err(error) => return Ok(Err(error)),
            };
            wait(core, &started.id)
        }
        "price-download" => {
            let started = match price_download::start(core) {
                Ok(job) => job,
                Err(error) => return Ok(Err(error)),
            };
            wait(core, &started.id)
        }
        "card-prices" => out(prices::card_prices(db, arg(0)?.parse().map_err(|_| "card-prices: passcode".to_owned())?)),
        "price-moves" => out(ygo_core::prices::moves::moves(db, json(&format!("\"{}\"", arg(0)?))?)),
        "best-prices" => out(prices::best_prices(db, &json::<Vec<u32>>(&arg(0)?)?, args.get(1).map(String::as_str))),
        "prices-dump" => out(db.read(|conn| {
            let mut statement = conn.prepare(
                "select id_product, passcode, set_code, version, exact_match, trend_cents from card_prices
                 where snapshot_id = (select max(id) from price_snapshots) order by id_product",
            )?;
            let rows: Vec<PriceRow> = statement
                .query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?, r.get(5)?)))?
                .collect::<Result<_, _>>()?;
            Ok(rows)
        })),
        "database-status" => out(database_import::status(db)),
        "database-sets" => out(database::sets(db)),
        "database-archetypes" => out(database::archetypes(db)),
        "database-search" => out(database::search(db, json(&arg(0)?)?)),
        "card" => {
            let passcode = arg(0)?
                .parse()
                .map_err(|_| "card: passcode must be a number".to_owned())?;
            out(database::card(
                db,
                passcode,
                json(&format!("\"{}\"", arg(1)?))?,
            ))
        }
        "recognize" => Ok(recognize::run(db, args)?
            .map(|report| serde_json::to_string_pretty(&report).expect("results serialise"))),
        "scan-dir" => {
            let dir = arg(0)?;
            out(ygo_core::settings::update(
                db,
                ygo_core::settings::SettingsPatch {
                    scan_dir: Some((dir != "off").then_some(dir)),
                    ..Default::default()
                },
            ))
        }
        "scan-check" => {
            let mut reader = ygo_core::recognize::ocr::system_reader;
            match ygo_core::scan::check(db, &mut reader, &|| eprintln!("changed")) {
                Ok(_) => out(ygo_core::scan::inbox(db)),
                Err(error) => Ok(Err(error)),
            }
        }
        "scan-inbox" => out(ygo_core::scan::inbox(db)),
        "decks" => out(decks::list(db)),
        "deck" => out(decks::get(db, &arg(0)?)),
        "wants" => out(wants::list(db, json(&format!("\"{}\"", arg(0)?))?)),
        "add-wants" => out(wants::add(db, json(&arg(0)?)?)),
        other => Err(format!("unknown command '{other}'")),
    }
}

/// Waits for an import to end, reporting the running stage on stderr, and prints the job.
fn wait(core: &Core, id: &str) -> Outcome {
    loop {
        std::thread::sleep(std::time::Duration::from_millis(500));
        let job = database_import::jobs(core, None)
            .into_iter()
            .find(|j| j.id == id)
            .expect("listed");
        if let Some(stage) = job
            .stages
            .iter()
            .find(|s| s.status == ImportStatus::RUNNING)
        {
            eprintln!("{:?} {}/{}", stage.stage, stage.done, stage.total);
        }
        if !matches!(job.status, ImportStatus::PENDING | ImportStatus::RUNNING) {
            // Let the import thread release its lock and finish writing.
            std::thread::sleep(std::time::Duration::from_millis(200));
            return out(Ok(job));
        }
    }
}

fn json<T: DeserializeOwned>(text: &str) -> Result<T, String> {
    serde_json::from_str(text).map_err(|error| format!("invalid JSON argument: {error}"))
}

fn out<T: Serialize>(result: Result<T, AppError>) -> Outcome {
    Ok(result.map(|value| serde_json::to_string(&value).expect("results serialise")))
}
