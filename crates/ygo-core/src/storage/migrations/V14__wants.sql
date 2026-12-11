-- The wishlist: cards the user wants, each with a target (a set, a rarity, both or neither) and a
-- price not to exceed. Belongs to the user like decks, not journaled. No foreign key to `cards`:
-- a want outlives a Database import that drops its card, as a deck does. One row per target:
-- adding the same card, set and rarity again raises the quantity instead.
create table wants (
  id              text    primary key,
  passcode        integer not null check (passcode > 0),
  set_code        text    check (set_code is null or length(set_code) between 1 and 8),
  rarity          text,
  quantity        integer not null check (quantity between 1 and 99),
  max_price_cents integer check (max_price_cents is null or max_price_cents >= 0),
  created_at      text    not null,
  updated_at      text    not null
);
create unique index uk_wants_target on wants (passcode, coalesce(set_code, ''), coalesce(rarity, ''));
