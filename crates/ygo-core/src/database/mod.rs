//! The reference Database: cards, translations, sets and printings, imported from upstream.
//! Reference data, reconstructible from upstream at any time — unlike the collection.

mod ask;
pub mod corrections;
pub(crate) mod criteria;
pub mod import;
pub mod model;
pub mod search;
pub mod store;
pub mod upstream;

#[cfg(test)]
mod tests;
