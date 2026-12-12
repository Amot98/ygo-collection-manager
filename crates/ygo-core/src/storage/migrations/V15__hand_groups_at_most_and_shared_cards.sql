-- The opening hand's groups ask for « at least n », « exactly n » or « at most n » of their cards
-- (at most 0: none of them), and a card may be in several groups of the same deck. Both tables are rebuilt: the
-- check on the minimum and the primary key of `deck_hand_cards` (one group per card) change.
-- Existing groups keep their minimum as « at least ».
create table deck_hand_groups_next (
  deck_id     text    not null references decks(id) on delete cascade,
  position    integer not null check (position between 0 and 3),
  name        text    not null check (length(name) <= 40),
  bound       text    not null check (bound in ('AT_LEAST', 'EXACTLY', 'AT_MOST')),
  bound_count integer not null check (bound_count between 0 and 3),
  check (bound = 'AT_MOST' or bound_count >= 1),
  primary key (deck_id, position)
);
insert into deck_hand_groups_next (deck_id, position, name, bound, bound_count)
  select deck_id, position, name, 'AT_LEAST', min_count from deck_hand_groups;

create table deck_hand_cards_next (
  deck_id        text    not null,
  group_position integer not null,
  position       integer not null,
  passcode       integer not null check (passcode > 0),
  primary key (deck_id, group_position, passcode),
  foreign key (deck_id, group_position)
    references deck_hand_groups_next (deck_id, position) on delete cascade
);
insert into deck_hand_cards_next (deck_id, group_position, position, passcode)
  select deck_id, group_position, position, passcode from deck_hand_cards;

drop table deck_hand_cards;
drop table deck_hand_groups;
-- Renaming the groups' table also renames the reference the cards' table makes to it.
alter table deck_hand_groups_next rename to deck_hand_groups;
alter table deck_hand_cards_next rename to deck_hand_cards;
