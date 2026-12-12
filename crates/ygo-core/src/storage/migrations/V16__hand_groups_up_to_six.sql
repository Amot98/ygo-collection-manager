-- A group of the opening hand may name up to 6 of its cards (a hand holds 6 at most): at least or
-- at most 1 to 6, exactly 0 to 6. « At most 0 » becomes « exactly 0 », which says the same
-- (« aucune »). Both tables are rebuilt, as in V15, for the new checks.
create table deck_hand_groups_next (
  deck_id     text    not null references decks(id) on delete cascade,
  position    integer not null check (position between 0 and 3),
  name        text    not null check (length(name) <= 40),
  bound       text    not null check (bound in ('AT_LEAST', 'EXACTLY', 'AT_MOST')),
  bound_count integer not null check (bound_count between 0 and 6),
  check (bound = 'EXACTLY' or bound_count >= 1),
  primary key (deck_id, position)
);
insert into deck_hand_groups_next (deck_id, position, name, bound, bound_count)
  select deck_id, position, name,
         case when bound = 'AT_MOST' and bound_count = 0 then 'EXACTLY' else bound end,
         bound_count
  from deck_hand_groups;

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
alter table deck_hand_groups_next rename to deck_hand_groups;
alter table deck_hand_cards_next rename to deck_hand_cards;
