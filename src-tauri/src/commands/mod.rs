//! The commands the front can invoke, one module per theme. Each one does no work of its own: it
//! is the seam where a window meets [`ygo_core::Core`]. They are `async` so Tauri runs them off
//! the main thread — a database call must never freeze the window.

pub mod app;
pub mod collection;
pub mod database;
pub mod decks;
pub mod history;
pub mod prices;
pub mod scan;
pub mod update;
pub mod wants;

pub type CommandResult<T> = Result<T, ygo_core::AppError>;
