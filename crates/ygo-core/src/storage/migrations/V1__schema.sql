-- ygo baseline schema. See docs/ARCHITECTURE.md §5.
--
-- Rules that hold for every later migration:
--  * enums are TEXT with no CHECK: a rarity upstream invents next year is a Rust constant, not a
--    migration;
--  * money is INTEGER cents;
--  * instants are ISO-8601 UTC TEXT;
--  * every constraint is named, so a later migration can refer to it.

create table meta (
  key   text primary key,
  value text not null
);

create table collections (
  id         text primary key,
  created_at text not null,
  updated_at text not null
);

create table collection_cards (
  id            text    primary key,
  collection_id text    not null references collections (id),
  passcode      integer not null check (passcode > 0),
  name          text    not null check (length(name) between 1 and 100),
  name_sort     text    not null,
  language      text    not null,
  quantity      integer not null check (quantity >= 1),
  set_code      text    not null check (length(set_code) between 1 and 8),
  rarity        text    not null,
  first_edition integer not null check (first_edition in (0, 1)),
  condition     text    not null,
  archetype     text    check (archetype is null or length(archetype) <= 100),
  price_cents   integer not null check (price_cents >= 0),
  comment       text    check (comment is null or length(comment) <= 100),
  version       integer not null default 1,
  created_at    text    not null,
  updated_at    text    not null,
  -- One row per physical printing: adding the same printing again merges into this row.
  constraint uk_collection_cards_printing
    unique (collection_id, passcode, language, set_code, rarity, first_edition, condition)
);
create index idx_collection_cards_passcode on collection_cards (collection_id, passcode);

create virtual table collection_cards_fts using fts5(
  name, comment,
  content = 'collection_cards', content_rowid = 'rowid',
  tokenize = 'unicode61 remove_diacritics 2', prefix = '2 3 4'
);
create trigger collection_cards_fts_ai after insert on collection_cards begin
  insert into collection_cards_fts (rowid, name, comment) values (new.rowid, new.name, new.comment);
end;
create trigger collection_cards_fts_ad after delete on collection_cards begin
  insert into collection_cards_fts (collection_cards_fts, rowid, name, comment)
    values ('delete', old.rowid, old.name, old.comment);
end;
create trigger collection_cards_fts_au after update of name, comment on collection_cards begin
  insert into collection_cards_fts (collection_cards_fts, rowid, name, comment)
    values ('delete', old.rowid, old.name, old.comment);
  insert into collection_cards_fts (rowid, name, comment) values (new.rowid, new.name, new.comment);
end;

create table collection_changes (
  id            text    primary key,
  collection_id text    not null references collections (id),
  sequence      integer not null,
  kind          text    not null,
  card_count    integer not null,
  summary       text,
  source        text,
  undone        integer not null check (undone in (0, 1)),
  created_at    text    not null,
  constraint uk_collection_changes_sequence unique (collection_id, sequence)
);

create table collection_change_entries (
  id          integer primary key,
  change_id   text not null references collection_changes (id) on delete cascade,
  card_id     text not null,
  before_json text,
  after_json  text
);
create index idx_change_entries_change on collection_change_entries (change_id);

create table saved_filters (
  id            text primary key,
  collection_id text not null references collections (id),
  scope         text not null,
  name          text not null check (length(name) between 1 and 60),
  state_json    text not null,
  created_at    text not null,
  constraint uk_saved_filters_scope_name unique (collection_id, scope, name)
);

create table cards (
  passcode      integer primary key,
  name          text    not null,
  name_sort     text    not null,
  description   text,
  pendulum_text text,
  frame         text    not null,
  attribute     text,
  type          text,
  level         integer,
  atk           integer,
  def           integer,
  ban_tcg       integer not null default 3,
  extra         integer not null check (extra in (0, 1)),
  archetype     text,
  updated_at    text    not null
);
create index idx_cards_archetype on cards (archetype);

create table card_subtypes (
  passcode integer not null references cards (passcode) on delete cascade,
  subtype  text    not null,
  constraint pk_card_subtypes primary key (passcode, subtype)
);

create table card_translations (
  passcode      integer not null references cards (passcode) on delete cascade,
  lang          text    not null,
  name          text    not null,
  name_sort     text    not null,
  description   text,
  pendulum_text text,
  constraint pk_card_translations primary key (passcode, lang)
);

-- One row per (card, language), English included; maintained by the catalogue writer.
create virtual table cards_fts using fts5(
  name, passcode unindexed, lang unindexed,
  tokenize = 'unicode61 remove_diacritics 2', prefix = '2 3 4'
);

create table sets (
  code         text    primary key,
  name         text    not null,
  total_cards  integer not null,
  release_date text
);

create table set_cards (
  id       integer primary key,
  set_code text    not null references sets (code),
  passcode integer not null,
  number   text    not null,
  rarity   text    not null,
  constraint uk_set_cards_printing unique (set_code, passcode, number, rarity)
);
create index idx_set_cards_passcode on set_cards (passcode);

create table catalogue_imports (
  source       text primary key,
  completed_at text not null,
  duration_ms  integer
);

create table price_snapshots (
  id                integer primary key,
  imported_at       text    not null,
  export_created_at text,
  matched           integer not null,
  unmatched         integer not null,
  sets_resolved     integer not null
);

create table card_prices (
  snapshot_id  integer not null references price_snapshots (id) on delete cascade,
  id_product   integer not null,
  passcode     integer not null,
  set_code     text    not null,
  id_expansion integer not null,
  product_name text    not null,
  version      integer,
  exact_match  integer not null check (exact_match in (0, 1)),
  avg_cents    integer,
  low_cents    integer,
  trend_cents  integer,
  avg1_cents   integer,
  avg7_cents   integer,
  avg30_cents  integer,
  constraint pk_card_prices primary key (snapshot_id, id_product)
);
create index idx_card_prices_set_passcode on card_prices (snapshot_id, set_code, passcode);
create index idx_card_prices_passcode on card_prices (snapshot_id, passcode);

create table settings (
  key        text primary key,
  value_json text not null
);
