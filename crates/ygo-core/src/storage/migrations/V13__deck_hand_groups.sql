-- The opening hand's groups of a deck: up to four named groups of Main Deck cards (starters, hand
-- traps…), each with the minimum to draw. Saved with the deck, replaced whole by each save, gone
-- with it. A card is in one group at most: the primary key of `deck_hand_cards` says so.
-- `name` may be empty (the window shows « Groupe n »).
create table deck_hand_groups (
  deck_id   text    not null references decks(id) on delete cascade,
  position  integer not null check (position between 0 and 3),
  name      text    not null check (length(name) <= 40),
  min_count integer not null check (min_count between 1 and 3),
  primary key (deck_id, position)
);

create table deck_hand_cards (
  deck_id        text    not null,
  group_position integer not null,
  position       integer not null,
  passcode       integer not null check (passcode > 0),
  primary key (deck_id, passcode),
  foreign key (deck_id, group_position)
    references deck_hand_groups (deck_id, position) on delete cascade
);
