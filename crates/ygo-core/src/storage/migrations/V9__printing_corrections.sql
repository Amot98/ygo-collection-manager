-- The user's corrections to the Database's printings (`database/corrections.rs`), when upstream
-- misses one (`ADD`: Pacte Artmage -Éveil- is a Common in DUAD) or lists one that does not exist
-- (`REMOVE`). The user's own data, kept across Database imports: each import skips the printings
-- removed here and puts back the ones added, forced runs included. Not journaled, like the price
-- rarity choices: it changes no copy of the collection. No foreign key: a correction outlives what
-- it names, and applies again once the Database has the set and the card.
create table printing_corrections (
  set_code     text    not null,
  passcode     integer not null,
  number       text    not null,
  rarity       text    not null,
  action       text    not null check (action in ('ADD', 'REMOVE')),
  corrected_at text    not null,
  constraint pk_printing_corrections primary key (set_code, passcode, number, rarity)
);
create index idx_printing_corrections_passcode on printing_corrections (passcode);
