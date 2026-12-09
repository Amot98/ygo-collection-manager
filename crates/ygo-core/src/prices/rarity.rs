//! Which rarity a Cardmarket product is. The files do not say: a set printing a card at two
//! rarities is two products with the same name. The Database knows the rarities of each
//! (set, card), so:
//!
//! - one product, one rarity: that rarity, **certain**;
//! - as many products as rarities, every one priced: the cheapest product is the lowest rarity,
//!   and so on — **estimated**, and only when the rarities are of distinct tiers and each price is
//!   at least twice the one below. Within a tier (Super against Ultra, Common against a parallel
//!   foil) the market does not follow the rarity: a starter deck's Common can be worth more than
//!   its parallel foil, a promotion's Super more than its Ultra;
//! - anything else: no rarity.
//!
//! Two kinds of sets are known better than that, and **certain**:
//!
//! - the Rarity Collections: Cardmarket creates a card's products one after the other, always in
//!   the same order of rarities ([`KNOWN_ORDERS`]), checked on each card by the chase rarity being
//!   its most expensive product;
//! - the Winner's Packs: every product is an Ultra Rare, the variants being stamps.

use crate::vocabulary::DatabaseRarity;

/// Sets whose products Cardmarket creates in a fixed order of rarities, by product id; the chase
/// rarity, which must be the card's most expensive product for the order to be trusted, is the
/// one at [`CHASE`]. The owner checked the order on Cardmarket (RA01, RA02).
const KNOWN_ORDERS: &[(&[&str], [DatabaseRarity; 7])] = {
    use DatabaseRarity as R;
    &[
        (
            &["RA01", "RA02", "RA03", "RA04"],
            [
                R::SUPER_RARE,
                R::ULTRA_RARE,
                R::SECRET_RARE,
                R::COLLECTOR_RARE,
                R::QUARTER_CENTURY_SECRET_RARE,
                R::PLATINUM_SECRET_RARE,
                R::ULTIMATE_RARE,
            ],
        ),
        (
            &["RA05"],
            [
                R::SUPER_RARE,
                R::ULTRA_RARE,
                R::SECRET_RARE,
                R::COLLECTOR_RARE,
                R::STARLIGHT_RARE,
                R::PLATINUM_SECRET_RARE,
                R::ULTIMATE_RARE,
            ],
        ),
    ]
};
const CHASE: usize = 4;

/// Winner's Packs (`WI26`…): one rarity in the Database, several stamped products.
fn single_rarity_set(set_code: &str) -> bool {
    set_code.len() == 4
        && set_code.starts_with("WI")
        && set_code[2..].chars().all(|c| c.is_ascii_digit())
}

/// Each price must be this many times the one below to tell two tiers apart.
const TIER_GAP: i64 = 2;

/// Broad steps of value, the only ones a price can tell apart.
fn tier(rarity: DatabaseRarity) -> Option<u8> {
    use DatabaseRarity as R;
    match rarity {
        R::COMMON | R::FOIL_RARE => Some(0),
        R::RARE => Some(1),
        R::SUPER_RARE
        | R::ULTRA_RARE
        | R::SECRET_RARE
        | R::GOLD_RARE
        | R::ULTIMATE_RARE
        | R::PRISMATIC_SECRET_RARE
        | R::PLATINUM_SECRET_RARE
        | R::GOLD_SECRET_RARE => Some(2),
        R::COLLECTOR_RARE
        | R::QUARTER_CENTURY_SECRET_RARE
        | R::GHOST_RARE
        | R::GOLD_GHOST_RARE
        | R::STARLIGHT_RARE
        | R::GRAND_MASTER_RARE => Some(3),
        R::UNKNOWN => None,
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct ProductRarity {
    pub rarity: DatabaseRarity,
    pub estimated: bool,
}

/// The rarity of each of one (set, card)'s products, given as `(product id, trend in cents)` in
/// product-id order, against the rarities the Database knows for it. In the order given; `None`
/// where unknown.
pub fn assign(
    set_code: &str,
    products: &[(u64, Option<i64>)],
    rarities: &[DatabaseRarity],
) -> Vec<Option<ProductRarity>> {
    let none = vec![None; products.len()];
    let certain = |rarity| {
        Some(ProductRarity {
            rarity,
            estimated: false,
        })
    };
    if let [rarity] = rarities
        && *rarity != DatabaseRarity::UNKNOWN
        && single_rarity_set(set_code)
    {
        return vec![certain(*rarity); products.len()];
    }
    if let Some((_, order)) = KNOWN_ORDERS
        .iter()
        .find(|(sets, _)| sets.contains(&set_code))
    {
        let same_rarities =
            rarities.len() == order.len() && order.iter().all(|r| rarities.contains(r));
        let chase = products.get(CHASE).and_then(|(_, trend)| *trend);
        let chase_dearest = chase.is_some_and(|chase| {
            products
                .iter()
                .enumerate()
                .all(|(index, (_, trend))| index == CHASE || trend.is_none_or(|t| t < chase))
        });
        if same_rarities && products.len() == order.len() && chase_dearest {
            return order.iter().map(|r| certain(*r)).collect();
        }
    }
    if products.len() != rarities.len() || rarities.contains(&DatabaseRarity::UNKNOWN) {
        return none;
    }
    if let ([_], [rarity]) = (products, rarities) {
        return vec![Some(ProductRarity {
            rarity: *rarity,
            estimated: false,
        })];
    }
    let mut by_tier: Vec<(u8, DatabaseRarity)> = rarities
        .iter()
        .filter_map(|r| tier(*r).map(|t| (t, *r)))
        .collect();
    by_tier.sort();
    if by_tier.len() != rarities.len() || by_tier.windows(2).any(|w| w[0].0 == w[1].0) {
        return none;
    }
    let Some(mut by_price) = products
        .iter()
        .enumerate()
        .map(|(index, (_, trend))| trend.filter(|t| *t > 0).map(|t| (t, index)))
        .collect::<Option<Vec<_>>>()
    else {
        return none;
    };
    by_price.sort();
    if by_price.windows(2).any(|w| w[1].0 < w[0].0 * TIER_GAP) {
        return none;
    }
    let mut out = none;
    for ((_, index), (_, rarity)) in by_price.into_iter().zip(by_tier) {
        out[index] = Some(ProductRarity {
            rarity,
            estimated: true,
        });
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use DatabaseRarity as R;

    fn certain(rarity: DatabaseRarity) -> Option<ProductRarity> {
        Some(ProductRarity {
            rarity,
            estimated: false,
        })
    }

    fn estimated(rarity: DatabaseRarity) -> Option<ProductRarity> {
        Some(ProductRarity {
            rarity,
            estimated: true,
        })
    }

    #[test]
    fn one_product_and_one_rarity_is_certain() {
        assert_eq!(
            assign("LOB", &[(1, None)], &[R::ULTRA_RARE]),
            [certain(R::ULTRA_RARE)]
        );
        assert_eq!(assign("LOB", &[(1, Some(5))], &[R::UNKNOWN]), [None]);
    }

    #[test]
    fn distinct_tiers_far_apart_in_price_are_estimated_cheapest_lowest() {
        // « Infernoble Arms - Almace » in DUNE: 0,31 € and 10,12 €.
        assert_eq!(
            assign(
                "DUNE",
                &[(722491, Some(1012)), (721707, Some(31))],
                &[R::ULTRA_RARE, R::QUARTER_CENTURY_SECRET_RARE]
            ),
            [
                estimated(R::QUARTER_CENTURY_SECRET_RARE),
                estimated(R::ULTRA_RARE)
            ]
        );
        assert_eq!(
            assign(
                "DUNE",
                &[(1, Some(10)), (2, Some(500)), (3, Some(40))],
                &[R::STARLIGHT_RARE, R::COMMON, R::SUPER_RARE]
            ),
            [
                estimated(R::COMMON),
                estimated(R::STARLIGHT_RARE),
                estimated(R::SUPER_RARE)
            ]
        );
    }

    const RA: [DatabaseRarity; 7] = [
        R::SUPER_RARE,
        R::ULTRA_RARE,
        R::SECRET_RARE,
        R::COLLECTOR_RARE,
        R::QUARTER_CENTURY_SECRET_RARE,
        R::PLATINUM_SECRET_RARE,
        R::ULTIMATE_RARE,
    ];

    #[test]
    fn a_rarity_collection_follows_cardmarket_s_order_when_its_chase_is_the_dearest() {
        // « Unchained Soul of Rage » in RA02, in product-id order.
        let trends = [31, 29, 74, 277, 1132, 97, 139];
        let products: Vec<(u64, Option<i64>)> = trends
            .iter()
            .enumerate()
            .map(|(i, t)| (769718 + i as u64, Some(*t)))
            .collect();
        let mut listed = RA;
        listed.sort();
        assert_eq!(
            assign("RA02", &products, &listed),
            RA.iter().map(|r| certain(*r)).collect::<Vec<_>>()
        );
        let mut cheap_chase = products.clone();
        cheap_chase[4].1 = Some(30);
        assert_eq!(
            assign("RA02", &cheap_chase, &listed),
            vec![None; 7],
            "the chase is not the dearest: the order is not trusted, and the tiers tell nothing"
        );
        assert_eq!(
            assign("RA02", &products[..6], &listed),
            vec![None; 6],
            "a product missing"
        );
        assert_eq!(
            assign("DUNE", &products, &listed),
            vec![None; 7],
            "only the sets whose order is known"
        );
    }

    #[test]
    fn every_product_of_a_winner_s_pack_is_its_one_rarity() {
        let products = [(1, Some(493)), (2, Some(4000)), (3, Some(2500))];
        assert_eq!(
            assign("WI26", &products, &[R::ULTRA_RARE]),
            vec![certain(R::ULTRA_RARE); 3]
        );
        assert_eq!(
            assign("WIRA", &products, &[R::ULTRA_RARE]),
            vec![None; 3],
            "Wing Raiders"
        );
    }

    #[test]
    fn anything_less_clear_has_no_rarity() {
        let none = [None, None];
        assert_eq!(
            assign(
                "DUNE",
                &[(1, Some(30)), (2, Some(500))],
                &[R::SUPER_RARE, R::ULTRA_RARE]
            ),
            none,
            "one tier"
        );
        assert_eq!(
            assign(
                "LOB",
                &[(1, Some(30)), (2, Some(500))],
                &[R::COMMON, R::FOIL_RARE]
            ),
            none,
            "one tier"
        );
        assert_eq!(
            assign(
                "LOB",
                &[(1, Some(30)), (2, Some(50))],
                &[R::COMMON, R::ULTRA_RARE]
            ),
            none,
            "prices too close"
        );
        assert_eq!(
            assign(
                "LOB",
                &[(1, Some(30)), (2, None)],
                &[R::COMMON, R::ULTRA_RARE]
            ),
            none,
            "one unpriced"
        );
        assert_eq!(
            assign("LOB", &[(1, Some(30)), (2, Some(500))], &[R::COMMON]),
            none,
            "more products than rarities"
        );
        assert_eq!(
            assign("LOB", &[(1, Some(30))], &[R::COMMON, R::ULTRA_RARE]),
            [None],
            "more rarities than products"
        );
    }
}
