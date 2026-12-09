-- The name of each Cardmarket expansion a price came from, read from its sealed products'
-- names (`prices/names.rs`, `expansion_label`): Cardmarket's files give singles only the
-- expansion's number. One set code can stand for several expansions (LOB: the original, its
-- European reprints, the 25th anniversary edition), which this name tells apart. Derived data,
-- written by each price import; an expansion no import has named has no row.
create table cardmarket_expansions (
  id_expansion integer primary key,
  name         text    not null
);
