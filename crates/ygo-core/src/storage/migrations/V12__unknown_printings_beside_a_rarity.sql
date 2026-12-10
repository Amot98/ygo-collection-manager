-- Upstream (YGOPRODeck) writes notes where the rarity goes (`New`, `Reprint`, `2`), which the
-- import read as an `UNKNOWN` printing beside the card's real ones (MAMS-001: Grand Master Rare,
-- Starlight Rare, Ultra Rare and « Inconnue »). The import now drops such a line when the card has
-- a known rarity at the same number in the set (`model::printings_by_set`); this removes the ones
-- already stored, and the user's removals of them, which no longer name anything.
delete from set_cards
where rarity = 'UNKNOWN'
  and exists (
    select 1 from set_cards k
    where k.set_code = set_cards.set_code and k.passcode = set_cards.passcode
      and k.number = set_cards.number and k.rarity <> 'UNKNOWN'
  );

delete from printing_corrections
where rarity = 'UNKNOWN'
  and exists (
    select 1 from set_cards k
    where k.set_code = printing_corrections.set_code and k.passcode = printing_corrections.passcode
      and k.number = printing_corrections.number and k.rarity <> 'UNKNOWN'
    union all
    select 1 from printing_corrections k
    where k.set_code = printing_corrections.set_code and k.passcode = printing_corrections.passcode
      and k.number = printing_corrections.number and k.rarity <> 'UNKNOWN'
  );
