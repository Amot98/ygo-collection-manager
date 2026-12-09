-- The rarity the user chose for a Cardmarket product, when the import could not tell it or told
-- it wrong (`prices/choices.rs`). The user's own data, kept across imports: a product id never
-- changes. Read over every snapshot, so it applies at once, without importing again. Not
-- journaled, like decks: it changes no copy of the collection, only the price one is valued at.
create table price_rarity_choices (
  id_product integer primary key,
  rarity     text    not null,
  chosen_at  text    not null
);
