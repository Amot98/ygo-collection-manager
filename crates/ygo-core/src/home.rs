//! Where the user's data lives.
//!
//! `~/.ygo` by default, `YGO_HOME` to point anywhere else (development, verification scripts —
//! never aim an experiment at the real folder). Artwork is `images/{passcode}.jpg`, Konami's deck
//! sheets `sheets/*.pdf`; any other folder found there is left alone.

use std::path::{Path, PathBuf};

use crate::error::AppResult;

pub const HOME_ENV: &str = "YGO_HOME";
const DATABASE_FILE: &str = "ygo.sqlite";

#[derive(Debug, Clone)]
pub struct Home {
    root: PathBuf,
}

impl Home {
    /// `YGO_HOME` if set and not blank, otherwise `<user home>/.ygo`.
    pub fn resolve() -> AppResult<Self> {
        if let Some(dir) = std::env::var_os(HOME_ENV).filter(|value| !value.is_empty()) {
            return Self::at(PathBuf::from(dir));
        }
        let user_home = std::env::var_os("USERPROFILE")
            .or_else(|| std::env::var_os("HOME"))
            .map(PathBuf::from)
            .ok_or_else(|| {
                crate::error::AppError::internal("Cannot locate the user's home directory")
            })?;
        Self::at(user_home.join(".ygo"))
    }

    /// Uses `root` as the data folder, creating it and its sub-folders.
    pub fn at(root: PathBuf) -> AppResult<Self> {
        let home = Self { root };
        for dir in [home.root.clone(), home.images_dir(), home.logs_dir()] {
            std::fs::create_dir_all(dir)?;
        }
        Ok(home)
    }

    pub fn root(&self) -> &Path {
        &self.root
    }

    pub fn database_file(&self) -> PathBuf {
        self.root.join(DATABASE_FILE)
    }

    pub fn images_dir(&self) -> PathBuf {
        self.root.join("images")
    }

    /// Konami's deck sheets, downloaded the first time one is filled (created then).
    pub fn sheets_dir(&self) -> PathBuf {
        self.root.join("sheets")
    }

    pub fn logs_dir(&self) -> PathBuf {
        self.root.join("logs")
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn creates_its_folders() {
        let dir = tempfile::tempdir().unwrap();
        let home = Home::at(dir.path().join("data")).unwrap();
        assert!(home.images_dir().is_dir());
        assert!(home.logs_dir().is_dir());
    }
}
