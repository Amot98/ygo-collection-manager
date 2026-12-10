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

use crate::vocabulary::DatabaseRarity;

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
        | R::OVERFRAME_ULTRA_RARE
        | R::SECRET_RARE
        | R::GOLD_RARE
        | R::ULTIMATE_RARE
        | R::PRISMATIC_SECRET_RARE
        | R::PLATINUM_RARE
        | R::PLATINUM_SECRET_RARE
        | R::GOLD_SECRET_RARE => Some(2),
        R::COLLECTOR_RARE
        | R::QUARTER_CENTURY_SECRET_RARE
        | R::GHOST_RARE
        | R::GOLD_GHOST_RARE
        | R::STARLIGHT_RARE
        | R::OVERFRAME_STARLIGHT_RARE
        | R::GRAND_MASTER_RARE => Some(3),
        R::UNKNOWN => None,
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct ProductRarity {
    pub rarity: DatabaseRarity,
    pub estimated: bool,
}

/// The rarity of each of one (set, card)'s products, given as `(product id, trend in cents)`,
/// against the rarities the Database knows for it. In the order given; `None` where unknown.
pub fn assign(
    products: &[(u64, Option<i64>)],
    rarities: &[DatabaseRarity],
) -> Vec<Option<ProductRarity>> {
    let none = vec![None; products.len()];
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
            assign(&[(1, None)], &[R::ULTRA_RARE]),
            [certain(R::ULTRA_RARE)]
        );
        assert_eq!(assign(&[(1, Some(5))], &[R::UNKNOWN]), [None]);
    }

    #[test]
    fn distinct_tiers_far_apart_in_price_are_estimated_cheapest_lowest() {
        // « Infernoble Arms - Almace » in DUNE: 0,31 € and 10,12 €.
        assert_eq!(
            assign(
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

    #[test]
    fn anything_less_clear_has_no_rarity() {
        let none = [None, None];
        assert_eq!(
            assign(
                &[(1, Some(30)), (2, Some(500))],
                &[R::SUPER_RARE, R::ULTRA_RARE]
            ),
            none,
            "one tier"
        );
        assert_eq!(
            assign(&[(1, Some(30)), (2, Some(500))], &[R::COMMON, R::FOIL_RARE]),
            none,
            "one tier"
        );
        assert_eq!(
            assign(&[(1, Some(30)), (2, Some(50))], &[R::COMMON, R::ULTRA_RARE]),
            none,
            "prices too close"
        );
        assert_eq!(
            assign(&[(1, Some(30)), (2, None)], &[R::COMMON, R::ULTRA_RARE]),
            none,
            "one unpriced"
        );
        assert_eq!(
            assign(&[(1, Some(30)), (2, Some(500))], &[R::COMMON]),
            none,
            "more products than rarities"
        );
        assert_eq!(
            assign(&[(1, Some(30))], &[R::COMMON, R::ULTRA_RARE]),
            [None],
            "more rarities than products"
        );
    }
}
