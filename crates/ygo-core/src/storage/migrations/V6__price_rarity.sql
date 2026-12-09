-- The rarity of a Cardmarket product. Cardmarket's files do not carry it: a set printing a card
-- at two rarities is two products with the same name. It is read from the Database's printings
-- (`prices/rarity.rs`): certain when the card has one product and one rarity in the set,
-- estimated (`rarity_estimated`) when the products' prices tell clearly distinct rarities apart,
-- otherwise left empty. Snapshots written before this migration have none.
alter table card_prices add column rarity text;
alter table card_prices add column rarity_estimated integer not null default 0
  check (rarity_estimated in (0, 1));
