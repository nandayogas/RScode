//! RScode core primitives shared by the Tauri shell and future native services.
//!
//! This crate intentionally has no external dependencies in Phase 1 so its
//! safety rules can be audited and tested in isolation.

use std::collections::BTreeMap;
use std::fmt;

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum CoreError {
    InvalidPath(String),
    DuplicatePath(String),
    InvalidManifest(String),
}

impl fmt::Display for CoreError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::InvalidPath(path) => write!(f, "invalid project path: {path:?}"),
            Self::DuplicatePath(path) => write!(f, "duplicate project path: {path:?}"),
            Self::InvalidManifest(message) => write!(f, "invalid project manifest: {message}"),
        }
    }
}

impl std::error::Error for CoreError {}

fn validate_segment(segment: &str) -> Result<(), CoreError> {
    let value = segment.trim();
    if value.is_empty()
        || value == "."
        || value == ".."
        || value.ends_with('.')
        || value.chars().any(|ch| ch.is_control() || "<>:\"|?*\\".contains(ch))
    {
        return Err(CoreError::InvalidPath(segment.to_owned()));
    }
    Ok(())
}

/// Normalize a project-relative POSIX path.
///
/// Absolute paths, Windows drive paths, empty paths, and `..` traversal are
/// rejected. Unicode file names are preserved.
pub fn normalize_project_path(input: &str) -> Result<String, CoreError> {
    let raw = input.trim().replace('\\', "/");
    if raw.is_empty() || raw.starts_with('/') || raw.as_bytes().get(1) == Some(&b':') {
        return Err(CoreError::InvalidPath(input.to_owned()));
    }
    let mut parts = Vec::new();
    for part in raw.split('/') {
        if part.is_empty() || part == "." {
            continue;
        }
        if part == ".." {
            return Err(CoreError::InvalidPath(input.to_owned()));
        }
        validate_segment(part)?;
        parts.push(part.trim());
    }
    if parts.is_empty() {
        return Err(CoreError::InvalidPath(input.to_owned()));
    }
    Ok(parts.join("/"))
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ProjectManifest {
    pub name: String,
    pub files: BTreeMap<String, String>,
    pub folders: Vec<String>,
}

impl ProjectManifest {
    pub fn new(name: impl Into<String>) -> Result<Self, CoreError> {
        let name = name.into();
        if name.trim().is_empty() {
            return Err(CoreError::InvalidManifest("project name is empty".into()));
        }
        Ok(Self {
            name,
            files: BTreeMap::new(),
            folders: Vec::new(),
        })
    }

    pub fn add_file(&mut self, path: &str, content: impl Into<String>) -> Result<(), CoreError> {
        let path = normalize_project_path(path)?;
        if self.files.contains_key(&path) || self.folders.contains(&path) {
            return Err(CoreError::DuplicatePath(path));
        }
        self.ensure_parent_folders(&path);
        self.files.insert(path, content.into());
        Ok(())
    }

    pub fn add_folder(&mut self, path: &str) -> Result<(), CoreError> {
        let path = normalize_project_path(path)?;
        if self.files.contains_key(&path) || self.folders.contains(&path) {
            return Err(CoreError::DuplicatePath(path));
        }
        self.ensure_parent_folders(&path);
        self.folders.push(path);
        self.folders.sort();
        Ok(())
    }

    fn ensure_parent_folders(&mut self, path: &str) {
        let parts: Vec<&str> = path.split('/').collect();
        for index in 1..parts.len() {
            let folder = parts[..index].join("/");
            if !self.folders.contains(&folder) {
                self.folders.push(folder);
            }
        }
        self.folders.sort();
    }

    pub fn validate(&self) -> Result<(), CoreError> {
        if self.name.trim().is_empty() {
            return Err(CoreError::InvalidManifest("project name is empty".into()));
        }
        for path in self.files.keys() {
            if normalize_project_path(path)? != *path {
                return Err(CoreError::InvalidPath(path.clone()));
            }
            if self.folders.contains(path) {
                return Err(CoreError::DuplicatePath(path.clone()));
            }
        }
        for folder in &self.folders {
            if normalize_project_path(folder)? != *folder {
                return Err(CoreError::InvalidPath(folder.clone()));
            }
        }
        Ok(())
    }
}

/// A recovery snapshot is only trusted when its checksum matches its payload.
/// The checksum is an integrity check for accidental corruption, not a
/// cryptographic authenticity mechanism.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RecoverySnapshot {
    pub saved_at_unix_ms: u64,
    pub payload: String,
    pub checksum: u64,
}

impl RecoverySnapshot {
    pub fn new(saved_at_unix_ms: u64, payload: impl Into<String>) -> Self {
        let payload = payload.into();
        let checksum = fnv1a64(payload.as_bytes());
        Self {
            saved_at_unix_ms,
            payload,
            checksum,
        }
    }

    pub fn is_intact(&self) -> bool {
        self.checksum == fnv1a64(self.payload.as_bytes())
    }
}

/// Pick the newest intact snapshot; corrupted newer snapshots are skipped.
pub fn newest_intact_snapshot<'a>(
    snapshots: &'a [RecoverySnapshot],
) -> Option<&'a RecoverySnapshot> {
    snapshots
        .iter()
        .filter(|snapshot| snapshot.is_intact())
        .max_by_key(|snapshot| snapshot.saved_at_unix_ms)
}

fn fnv1a64(bytes: &[u8]) -> u64 {
    const OFFSET: u64 = 0xcbf2_9ce4_8422_2325;
    const PRIME: u64 = 0x0000_0100_0000_01b3;
    let mut hash = OFFSET;
    for byte in bytes {
        hash ^= u64::from(*byte);
        hash = hash.wrapping_mul(PRIME);
    }
    hash
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn normalize_accepts_nested_unicode_path() {
        assert_eq!(
            normalize_project_path("src/komponen/☕-kopi.tsx").unwrap(),
            "src/komponen/☕-kopi.tsx"
        );
    }

    #[test]
    fn normalize_rejects_empty_absolute_and_traversal() {
        assert!(normalize_project_path("").is_err());
        assert!(normalize_project_path("/etc/passwd").is_err());
        assert!(normalize_project_path("../secret.txt").is_err());
        assert!(normalize_project_path("src/../../secret.txt").is_err());
    }

    #[test]
    fn manifest_adds_nested_file_and_rejects_duplicate() {
        let mut manifest = ProjectManifest::new("demo").unwrap();
        manifest.add_file("src/main.rs", "fn main() {}").unwrap();
        assert!(manifest.folders.contains(&"src".to_owned()));
        assert!(matches!(
            manifest.add_file("src/main.rs", "again"),
            Err(CoreError::DuplicatePath(_))
        ));
        manifest.validate().unwrap();
    }

    #[test]
    fn recovery_skips_corrupted_newest_snapshot() {
        let old = RecoverySnapshot::new(100, "old");
        let mut corrupted = RecoverySnapshot::new(200, "new");
        corrupted.payload.push_str("-tampered");
        let snapshots = [old, corrupted];
        assert_eq!(newest_intact_snapshot(&snapshots).unwrap().payload, "old");
    }
}
