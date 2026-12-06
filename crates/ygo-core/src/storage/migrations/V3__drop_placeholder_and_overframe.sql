-- YGOPRODeck's « ??? » card stands for cards a player left unrevealed in a deck list: it is not a
-- card anyone collects, and the catalogue import now skips it. Remove what earlier imports wrote.
delete from cards_fts where passcode in (select passcode from cards where name = '???');
delete from set_cards where passcode in (select passcode from cards where name = '???');
delete from card_prices where passcode in (select passcode from cards where name = '???');
delete from cards where name = '???';

-- Overframe Ultra Rare and Overframe Starlight Rare are no longer rarities of their own (owner's
-- decision): upstream's labels now map to Ultra Rare and Starlight Rare. A printing already known
-- under both names keeps one row.
update or ignore set_cards set rarity = 'ULTRA_RARE' where rarity = 'OVERFRAME_ULTRA_RARE';
update or ignore set_cards set rarity = 'STARLIGHT_RARE' where rarity = 'OVERFRAME_STARLIGHT_RARE';
delete from set_cards where rarity in ('OVERFRAME_ULTRA_RARE', 'OVERFRAME_STARLIGHT_RARE');

-- The collection was moved off them by hand before this release; a copy left behind takes the
-- same rarity, and the journal's snapshots follow so that undoing an old change restores a
-- rarity that still exists.
update collection_cards set rarity = 'ULTRA_RARE' where rarity = 'OVERFRAME_ULTRA_RARE';
update collection_cards set rarity = 'STARLIGHT_RARE' where rarity = 'OVERFRAME_STARLIGHT_RARE';
update collection_change_entries
   set before_json = replace(replace(before_json, '"OVERFRAME_ULTRA_RARE"', '"ULTRA_RARE"'),
                             '"OVERFRAME_STARLIGHT_RARE"', '"STARLIGHT_RARE"'),
       after_json  = replace(replace(after_json, '"OVERFRAME_ULTRA_RARE"', '"ULTRA_RARE"'),
                             '"OVERFRAME_STARLIGHT_RARE"', '"STARLIGHT_RARE"')
 where before_json like '%OVERFRAME%' or after_json like '%OVERFRAME%';
update saved_filters
   set state_json = replace(replace(state_json, '"OVERFRAME_ULTRA_RARE"', '"ULTRA_RARE"'),
                            '"OVERFRAME_STARLIGHT_RARE"', '"STARLIGHT_RARE"')
 where state_json like '%OVERFRAME%';
