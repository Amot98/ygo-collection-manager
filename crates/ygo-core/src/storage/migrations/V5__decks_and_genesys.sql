-- Decks, and what the deck builder needs from the Database.
--
-- `cards.pendulum`: Pendulum monsters filed under another frame (Fusion, Synchro, Xyz, Ritual
-- Pendulums) were not told apart. Genesys forbids every Pendulum monster. The best guess for
-- cards already stored is their frame or a pendulum text; the next Database or Genesys import
-- writes the exact value.
alter table cards add column pendulum integer not null default 0;
update cards set pendulum = 1 where frame = 'PENDULUM' or pendulum_text is not null;

-- The Genesys point list: only the cards that cost points (every other card costs 0). Reference
-- data like the banlist: replaced whole by each import, its date in `database_imports` (`GENESYS`).
-- Keyed by passcode without a foreign key, so a list read before the Database applies once the
-- cards arrive.
create table genesys_points (
  passcode integer primary key check (passcode > 0),
  points   integer not null check (points > 0)
);

-- Decks belong to the user, like the collection, but are not journaled: the deck builder has its
-- own undo while a deck is open. Names need not be unique. `cover_passcode`: the card chosen to
-- illustrate the deck in the lists, one of its own (none: its first card).
create table decks (
  id             text primary key,
  name           text not null check (length(name) between 1 and 64),
  cover_passcode integer check (cover_passcode is null or cover_passcode > 0),
  created_at     text not null,
  updated_at text not null
);

-- One row per copy, in display order within its zone. No foreign key to `cards`: a deck keeps a
-- card the Database no longer lists (it shows as unknown).
create table deck_cards (
  deck_id  text    not null references decks(id) on delete cascade,
  zone     text    not null check (zone in ('MAIN', 'EXTRA', 'SIDE')),
  position integer not null check (position >= 0),
  passcode integer not null check (passcode > 0),
  primary key (deck_id, zone, position)
);
create index idx_deck_cards_passcode on deck_cards (passcode);
