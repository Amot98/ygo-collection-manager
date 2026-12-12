//! SQLite: one file, one writer, a few readers.
//!
//! WAL lets readers run while the writer commits. Every connection gets the same pragmas and the
//! `fold` SQL function, so a query behaves the same whichever connection serves it.

use std::path::Path;
use std::sync::{Mutex, MutexGuard};

use r2d2::{CustomizeConnection, Pool};
use r2d2_sqlite::SqliteConnectionManager;
use rusqlite::functions::FunctionFlags;
use rusqlite::{Connection, OpenFlags, Transaction};
use rusqlite_migration::{M, Migrations};

use crate::error::{AppError, AppResult, ErrorCode};

const READERS: u32 = 4;

/// The schema, in order. Appending is the only allowed change: an edited migration would leave
/// every existing database on a schema no file describes.
const MIGRATIONS: &[&str] = &[
    include_str!("migrations/V1__schema.sql"),
    include_str!("migrations/V2__change_fields.sql"),
    include_str!("migrations/V3__drop_placeholder_and_overframe.sql"),
    include_str!("migrations/V4__rename_catalogue_to_database.sql"),
    include_str!("migrations/V5__decks_and_genesys.sql"),
    include_str!("migrations/V6__price_rarity.sql"),
    include_str!("migrations/V7__price_rarity_choices.sql"),
    include_str!("migrations/V8__cardmarket_expansions.sql"),
    include_str!("migrations/V9__printing_corrections.sql"),
    include_str!("migrations/V10__scan_folder.sql"),
    include_str!("migrations/V11__price_products_removed.sql"),
    include_str!("migrations/V12__unknown_printings_beside_a_rarity.sql"),
    include_str!("migrations/V13__deck_hand_groups.sql"),
    include_str!("migrations/V14__wants.sql"),
    include_str!("migrations/V15__hand_groups_at_most_and_shared_cards.sql"),
    include_str!("migrations/V16__hand_groups_up_to_six.sql"),
];

pub struct Db {
    writer: Mutex<Connection>,
    readers: Pool<SqliteConnectionManager>,
}

impl Db {
    /// Opens (creating if needed) and migrates the database at `path`.
    ///
    /// A database written by a newer version of the application is refused rather than opened:
    /// running old code over a schema it does not know is how data gets damaged.
    pub fn open(path: &Path) -> AppResult<Self> {
        let mut writer = Connection::open(path)?;
        configure(&writer)?;
        writer.pragma_update(None, "journal_mode", "WAL")?;
        migrate(&mut writer)?;

        let manager = SqliteConnectionManager::file(path)
            .with_flags(OpenFlags::SQLITE_OPEN_READ_ONLY | OpenFlags::SQLITE_OPEN_URI);
        let readers = Pool::builder()
            .max_size(READERS)
            .connection_customizer(Box::new(Configure))
            .build(manager)?;

        Ok(Self {
            writer: Mutex::new(writer),
            readers,
        })
    }

    /// Runs `f` on a read-only connection.
    pub fn read<T>(&self, f: impl FnOnce(&Connection) -> AppResult<T>) -> AppResult<T> {
        let connection = self.readers.get()?;
        f(&connection)
    }

    /// Runs `f` in a write transaction, committed if `f` succeeds and rolled back otherwise.
    pub fn write<T>(&self, f: impl FnOnce(&Transaction<'_>) -> AppResult<T>) -> AppResult<T> {
        let mut connection = self.writer();
        let transaction = connection.transaction()?;
        let value = f(&transaction)?;
        transaction.commit()?;
        Ok(value)
    }

    /// `PRAGMA quick_check`: `true` when SQLite finds nothing wrong with the file.
    pub fn quick_check(&self) -> AppResult<bool> {
        self.read(|connection| {
            let result: String =
                connection.query_row("pragma quick_check", [], |row| row.get(0))?;
            if result != "ok" {
                tracing::error!(%result, "database integrity check failed");
            }
            Ok(result == "ok")
        })
    }

    fn writer(&self) -> MutexGuard<'_, Connection> {
        // A panic while holding the lock leaves the connection usable: SQLite rolls the open
        // transaction back when it is dropped, so recovering the guard is safe.
        self.writer
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
    }
}

#[derive(Debug)]
struct Configure;

impl CustomizeConnection<Connection, rusqlite::Error> for Configure {
    fn on_acquire(&self, connection: &mut Connection) -> Result<(), rusqlite::Error> {
        configure(connection)
    }
}

fn configure(connection: &Connection) -> Result<(), rusqlite::Error> {
    connection.pragma_update(None, "foreign_keys", "ON")?;
    connection.pragma_update(None, "busy_timeout", 5000)?;
    connection.pragma_update(None, "synchronous", "NORMAL")?;
    connection.create_scalar_function(
        "fold",
        1,
        FunctionFlags::SQLITE_UTF8 | FunctionFlags::SQLITE_DETERMINISTIC,
        |ctx| {
            let text: Option<String> = ctx.get(0)?;
            Ok(text.map(|text| crate::text::fold(&text)))
        },
    )
}

fn migrate(connection: &mut Connection) -> AppResult<()> {
    let known = MIGRATIONS.len() as i64;
    let current: i64 = connection.pragma_query_value(None, "user_version", |row| row.get(0))?;
    if current > known {
        return Err(AppError::new(
            ErrorCode::DatabaseTooNew,
            format!(
                "This database was written by a newer version of ygo (schema {current}, this version knows {known}). Install the latest version."
            ),
        ));
    }
    let migrations = Migrations::new(MIGRATIONS.iter().map(|sql| M::up(sql)).collect());
    migrations.to_latest(connection).map_err(|error| {
        tracing::error!(%error, "database migration failed");
        AppError::internal(
            "The database could not be upgraded; the application log has the details",
        )
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn migrates_a_new_database_and_reopens_it() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("test.sqlite");

        let db = Db::open(&path).unwrap();
        assert!(db.quick_check().unwrap());
        drop(db);

        let db = Db::open(&path).unwrap();
        let tables: i64 = db
            .read(|c| Ok(c.query_row("select count(*) from sqlite_master where type = 'table' and name = 'collection_cards'", [], |r| r.get(0))?))
            .unwrap();
        assert_eq!(tables, 1);
    }

    #[test]
    fn v15_keeps_the_hand_groups_as_at_least_and_lets_groups_share_a_card() {
        let mut connection = Connection::open_in_memory().unwrap();
        connection
            .pragma_update(None, "foreign_keys", true)
            .unwrap();
        Migrations::new(MIGRATIONS[..14].iter().map(|sql| M::up(sql)).collect())
            .to_latest(&mut connection)
            .unwrap();
        connection
            .execute_batch(
                "insert into decks (id, name, created_at, updated_at) values ('d', 'Deck', 'now', 'now');
                 insert into deck_hand_groups values ('d', 0, 'Starters', 2), ('d', 1, '', 1);
                 insert into deck_hand_cards values ('d', 0, 0, 10), ('d', 0, 1, 11), ('d', 1, 0, 12);",
            )
            .unwrap();

        // Up to V15 only: V16 lets « exactly » name 0.
        Migrations::new(MIGRATIONS[..15].iter().map(|sql| M::up(sql)).collect())
            .to_latest(&mut connection)
            .unwrap();

        let groups: Vec<(i64, String, String, i64)> = connection
            .prepare(
                "select position, name, bound, bound_count from deck_hand_groups order by position",
            )
            .unwrap()
            .query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)))
            .unwrap()
            .collect::<Result<_, _>>()
            .unwrap();
        assert_eq!(
            groups,
            [
                (0, "Starters".to_owned(), "AT_LEAST".to_owned(), 2),
                (1, String::new(), "AT_LEAST".to_owned(), 1)
            ]
        );
        // « Exactly » is a bound too, never of 0.
        connection
            .execute(
                "insert into deck_hand_groups values ('d', 2, '', 'EXACTLY', 1)",
                [],
            )
            .unwrap();
        assert!(
            connection
                .execute(
                    "insert into deck_hand_groups values ('d', 3, '', 'EXACTLY', 0)",
                    []
                )
                .is_err()
        );
        connection
            .execute("delete from deck_hand_groups where position = 2", [])
            .unwrap();
        // A card already in a group joins another; the cards still go with their group and deck.
        connection
            .execute("insert into deck_hand_cards values ('d', 1, 1, 10)", [])
            .unwrap();
        let cards = |c: &Connection| -> i64 {
            c.query_row("select count(*) from deck_hand_cards", [], |r| r.get(0))
                .unwrap()
        };
        assert_eq!(cards(&connection), 4);
        connection
            .execute("delete from deck_hand_groups where position = 1", [])
            .unwrap();
        assert_eq!(cards(&connection), 2);
        connection.execute("delete from decks", []).unwrap();
        assert_eq!(cards(&connection), 0);
    }

    #[test]
    fn v16_turns_at_most_none_into_exactly_none_and_allows_up_to_six() {
        let mut connection = Connection::open_in_memory().unwrap();
        connection
            .pragma_update(None, "foreign_keys", true)
            .unwrap();
        Migrations::new(MIGRATIONS[..15].iter().map(|sql| M::up(sql)).collect())
            .to_latest(&mut connection)
            .unwrap();
        connection
            .execute_batch(
                "insert into decks (id, name, created_at, updated_at) values ('d', 'Deck', 'now', 'now');
                 insert into deck_hand_groups values ('d', 0, 'Starters', 'AT_LEAST', 2),
                   ('d', 1, 'Briques', 'AT_MOST', 0), ('d', 2, '', 'AT_MOST', 1), ('d', 3, '', 'EXACTLY', 3);
                 insert into deck_hand_cards values ('d', 0, 0, 10), ('d', 1, 0, 10), ('d', 3, 0, 11);",
            )
            .unwrap();

        migrate(&mut connection).unwrap();

        let groups: Vec<(i64, String, i64)> = connection
            .prepare("select position, bound, bound_count from deck_hand_groups order by position")
            .unwrap()
            .query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))
            .unwrap()
            .collect::<Result<_, _>>()
            .unwrap();
        assert_eq!(
            groups,
            [
                (0, "AT_LEAST".to_owned(), 2),
                (1, "EXACTLY".to_owned(), 0),
                (2, "AT_MOST".to_owned(), 1),
                (3, "EXACTLY".to_owned(), 3)
            ]
        );
        let cards: i64 = connection
            .query_row("select count(*) from deck_hand_cards", [], |r| r.get(0))
            .unwrap();
        assert_eq!(cards, 3);
        // Up to 6 now; « at most 0 » and 7 are refused.
        connection
            .execute("delete from deck_hand_groups", [])
            .unwrap();
        connection
            .execute(
                "insert into deck_hand_groups values ('d', 0, '', 'AT_MOST', 6)",
                [],
            )
            .unwrap();
        for (bound, count) in [("AT_MOST", 0), ("AT_LEAST", 7)] {
            assert!(
                connection
                    .execute(
                        "insert into deck_hand_groups values ('d', 1, '', ?1, ?2)",
                        rusqlite::params![bound, count],
                    )
                    .is_err()
            );
        }
        connection.execute("delete from decks", []).unwrap();
        let cards: i64 = connection
            .query_row("select count(*) from deck_hand_cards", [], |r| r.get(0))
            .unwrap();
        assert_eq!(cards, 0);
    }

    #[test]
    fn v4_renames_the_catalogue_to_the_database() {
        let mut connection = Connection::open_in_memory().unwrap();
        Migrations::new(MIGRATIONS[..3].iter().map(|sql| M::up(sql)).collect())
            .to_latest(&mut connection)
            .unwrap();
        connection
            .execute_batch(
                "insert into collections values ('c', 'now', 'now');
                 insert into catalogue_imports values ('CATALOGUE', 'then', 42);
                 insert into saved_filters values ('a', 'c', 'MINE', 'Mine', '{}', 'now');
                 insert into saved_filters values ('b', 'c', 'CATALOGUE', 'Db', '{}', 'now');",
            )
            .unwrap();

        migrate(&mut connection).unwrap();

        let source: (String, i64) = connection
            .query_row(
                "select source, duration_ms from database_imports",
                [],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .unwrap();
        assert_eq!(source, ("DATABASE".to_owned(), 42));
        let scopes: Vec<String> = connection
            .prepare("select scope from saved_filters order by id")
            .unwrap()
            .query_map([], |r| r.get(0))
            .unwrap()
            .collect::<Result<_, _>>()
            .unwrap();
        assert_eq!(scopes, ["COLLECTION", "DATABASE"]);
    }

    #[test]
    fn v5_guesses_which_stored_cards_are_pendulums() {
        let mut connection = Connection::open_in_memory().unwrap();
        Migrations::new(MIGRATIONS[..4].iter().map(|sql| M::up(sql)).collect())
            .to_latest(&mut connection)
            .unwrap();
        connection
            .execute_batch(
                "insert into cards (passcode, name, name_sort, frame, extra, updated_at) values
                   (1, 'Odd-Eyes', 'odd-eyes', 'PENDULUM', 0, 'now'),
                   (3, 'Magician', 'magician', 'NORMAL', 0, 'now');
                 insert into cards (passcode, name, name_sort, frame, extra, pendulum_text, updated_at)
                   values (2, 'Odd-Eyes Venom', 'odd-eyes venom', 'FUSION', 1, 'Scale effect', 'now');",
            )
            .unwrap();

        migrate(&mut connection).unwrap();

        let pendulums: Vec<i64> = connection
            .prepare("select passcode from cards where pendulum = 1 order by passcode")
            .unwrap()
            .query_map([], |r| r.get(0))
            .unwrap()
            .collect::<Result<_, _>>()
            .unwrap();
        assert_eq!(pendulums, [1, 2]);
    }

    #[test]
    fn v12_drops_the_unknown_printings_beside_a_known_rarity() {
        let mut connection = Connection::open_in_memory().unwrap();
        Migrations::new(MIGRATIONS[..11].iter().map(|sql| M::up(sql)).collect())
            .to_latest(&mut connection)
            .unwrap();
        connection
            .execute_batch(
                "insert into sets (code, name, total_cards) values ('MAMS', 'Magnificent Maestros', 3);
                 insert into set_cards (set_code, passcode, number, rarity) values
                   ('MAMS', 1, '001', 'GRAND_MASTER_RARE'), ('MAMS', 1, '001', 'UNKNOWN'),
                   ('MAMS', 2, '002', 'ULTRA_RARE'), ('MAMS', 3, '003', 'UNKNOWN');
                 insert into printing_corrections (set_code, passcode, number, rarity, action, corrected_at) values
                   ('MAMS', 2, '002', 'UNKNOWN', 'REMOVE', 'now'), ('MAMS', 2, '002', 'ULTRA_RARE', 'ADD', 'now'),
                   ('MAMS', 3, '003', 'UNKNOWN', 'REMOVE', 'now');",
            )
            .unwrap();

        migrate(&mut connection).unwrap();

        let rows = |sql: &str| -> Vec<String> {
            connection
                .prepare(sql)
                .unwrap()
                .query_map([], |r| r.get(0))
                .unwrap()
                .collect::<Result<_, _>>()
                .unwrap()
        };
        assert_eq!(
            rows("select passcode || ' ' || rarity from set_cards order by 1"),
            ["1 GRAND_MASTER_RARE", "2 ULTRA_RARE", "3 UNKNOWN"],
            "an UNKNOWN printing alone at its number stays"
        );
        assert_eq!(
            rows("select passcode || ' ' || rarity from printing_corrections order by 1"),
            ["2 ULTRA_RARE", "3 UNKNOWN"]
        );
    }

    #[test]
    fn refuses_a_database_from_a_newer_version() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("test.sqlite");
        Db::open(&path).unwrap();
        Connection::open(&path)
            .unwrap()
            .pragma_update(None, "user_version", 99)
            .unwrap();

        let error = Db::open(&path)
            .err()
            .expect("a newer schema must be refused");
        assert_eq!(error.code, ErrorCode::DatabaseTooNew);
    }

    #[test]
    fn fold_is_available_in_sql_and_writes_roll_back_on_error() {
        let dir = tempfile::tempdir().unwrap();
        let db = Db::open(&dir.path().join("test.sqlite")).unwrap();

        let folded: String = db
            .read(|c| Ok(c.query_row("select fold('Élan')", [], |r| r.get(0))?))
            .unwrap();
        assert_eq!(folded, "elan");

        let result: AppResult<()> = db.write(|tx| {
            tx.execute("insert into meta (key, value) values ('k', 'v')", [])?;
            Err(AppError::validation("abort"))
        });
        assert!(result.is_err());
        let count: i64 = db
            .read(|c| Ok(c.query_row("select count(*) from meta", [], |r| r.get(0))?))
            .unwrap();
        assert_eq!(count, 0);
    }

    #[test]
    fn full_text_index_follows_the_collection_table() {
        let dir = tempfile::tempdir().unwrap();
        let db = Db::open(&dir.path().join("test.sqlite")).unwrap();
        db.write(|tx| {
            tx.execute("insert into collections values ('c', 'now', 'now')", [])?;
            tx.execute(
                "insert into collection_cards (id, collection_id, passcode, name, name_sort, language, quantity, set_code, rarity, first_edition, condition, price_cents, created_at, updated_at)
                 values ('a', 'c', 46986414, 'Dark Magician', 'dark magician', 'EN', 1, 'LOB', 'ULTRA_RARE', 0, 'NM', 250, 'now', 'now')",
                [],
            )?;
            Ok(())
        })
        .unwrap();
        let hits = |q: &str| -> i64 {
            db.read(|c| {
                Ok(c.query_row(
                    "select count(*) from collection_cards_fts where collection_cards_fts match ?1",
                    [q],
                    |r| r.get(0),
                )?)
            })
            .unwrap()
        };
        assert_eq!(hits("\"mag\"*"), 1);

        db.write(|tx| {
            Ok(tx
                .execute(
                    "update collection_cards set name = 'Blue-Eyes White Dragon' where id = 'a'",
                    [],
                )
                .map(|_| ())?)
        })
        .unwrap();
        assert_eq!(hits("\"mag\"*"), 0);
        assert_eq!(hits("\"blue\"*"), 1);

        db.write(|tx| Ok(tx.execute("delete from collection_cards", []).map(|_| ())?))
            .unwrap();
        assert_eq!(hits("\"blue\"*"), 0);
    }
}
