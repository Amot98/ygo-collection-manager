-- The Cardmarket products the user removed from a card's prices (`prices/choices.rs`): a product
-- matched to the card that does not exist as such (a rarity Cardmarket lists by mistake). The
-- user's own data, kept across imports: a product id never changes. A removed product prices
-- nothing (« dès », the collection's value, sets' completion) and its row is listed apart, to be
-- restored. Not journaled, like the rarity choices.
create table price_products_removed (
  id_product integer primary key,
  removed_at text    not null
);
