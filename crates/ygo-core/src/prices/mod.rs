//! Cardmarket prices: the import of a user-supplied export, and the prices it yields.
//! Derived data — reconstructible by importing the export again.

pub mod choices;
pub mod download;
pub mod files;
pub mod import;
pub mod moves;
pub mod names;
pub mod query;
pub mod rarity;
pub mod resolvers;

#[cfg(test)]
mod tests;
