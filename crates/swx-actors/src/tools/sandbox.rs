use std::fmt;
use std::path::{Path, PathBuf};

use swx_core::ownership::OwnershipMap;

#[derive(Debug, Clone)]
pub struct SandboxError {
    pub kind: SandboxErrorKind,
    pub path: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum SandboxErrorKind {
    PathEscapesRoot,
    NotWritable,
    NotReadable,
    OwnershipViolation,
}

impl fmt::Display for SandboxError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match &self.kind {
            SandboxErrorKind::PathEscapesRoot => {
                write!(f, "path escapes sandbox root: {}", self.path)
            }
            SandboxErrorKind::NotWritable => write!(f, "sandbox is read-only: {}", self.path),
            SandboxErrorKind::NotReadable => write!(f, "path is not readable: {}", self.path),
            SandboxErrorKind::OwnershipViolation => write!(f, "{}", self.path),
        }
    }
}

impl std::error::Error for SandboxError {}

pub struct Sandbox {
    root: PathBuf,
    writable: bool,
    /// Optional agent ID for ownership enforcement.
    agent_id: Option<String>,
    /// Optional ownership map for file boundary enforcement.
    ownership: Option<OwnershipMap>,
}

impl Sandbox {
    pub fn new(root: PathBuf) -> Self {
        Self {
            root,
            writable: true,
            agent_id: None,
            ownership: None,
        }
    }

    pub fn read_only(root: PathBuf) -> Self {
        Self {
            root,
            writable: false,
            agent_id: None,
            ownership: None,
        }
    }

    /// Create a sandbox with file ownership enforcement.
    /// Writes are checked against the ownership map for the given agent.
    pub fn with_ownership(root: PathBuf, agent_id: String, ownership: OwnershipMap) -> Self {
        Self {
            root,
            writable: true,
            agent_id: Some(agent_id),
            ownership: Some(ownership),
        }
    }

    pub fn resolve_path(&self, path: &str) -> Result<PathBuf, SandboxError> {
        if path.starts_with('/') {
            return Err(SandboxError {
                kind: SandboxErrorKind::PathEscapesRoot,
                path: path.to_string(),
            });
        }

        let joined = self.root.join(path);

        if joined.exists() {
            let canonical = joined.canonicalize().map_err(|_| SandboxError {
                kind: SandboxErrorKind::PathEscapesRoot,
                path: path.to_string(),
            })?;
            let canonical_root = self.root.canonicalize().map_err(|_| SandboxError {
                kind: SandboxErrorKind::PathEscapesRoot,
                path: path.to_string(),
            })?;
            if !canonical.starts_with(&canonical_root) {
                return Err(SandboxError {
                    kind: SandboxErrorKind::PathEscapesRoot,
                    path: path.to_string(),
                });
            }
            return Ok(canonical);
        }

        // For non-existent paths: canonicalize nearest existing ancestor
        let mut ancestor = joined.as_path();
        loop {
            if let Some(parent) = ancestor.parent() {
                if parent.exists() {
                    let canonical_parent = parent.canonicalize().map_err(|_| SandboxError {
                        kind: SandboxErrorKind::PathEscapesRoot,
                        path: path.to_string(),
                    })?;
                    let canonical_root = self.root.canonicalize().map_err(|_| SandboxError {
                        kind: SandboxErrorKind::PathEscapesRoot,
                        path: path.to_string(),
                    })?;
                    if !canonical_parent.starts_with(&canonical_root) {
                        return Err(SandboxError {
                            kind: SandboxErrorKind::PathEscapesRoot,
                            path: path.to_string(),
                        });
                    }
                    let remaining = joined.strip_prefix(parent).unwrap_or(joined.as_path());
                    return Ok(canonical_parent.join(remaining));
                }
                ancestor = parent;
            } else {
                return Err(SandboxError {
                    kind: SandboxErrorKind::PathEscapesRoot,
                    path: path.to_string(),
                });
            }
        }
    }

    pub fn can_read(&self, _path: &Path) -> bool {
        true
    }

    pub fn can_write(&self, _path: &Path) -> bool {
        self.writable
    }

    /// Check write permission including ownership enforcement.
    /// Returns Ok(()) if allowed, Err with ownership violation message if blocked.
    pub fn check_write(&self, relative_path: &str) -> Result<(), SandboxError> {
        if !self.writable {
            return Err(SandboxError {
                kind: SandboxErrorKind::NotWritable,
                path: relative_path.to_string(),
            });
        }

        if let (Some(agent_id), Some(ownership)) = (&self.agent_id, &self.ownership) {
            if let Err(violation) = ownership.check_write(agent_id, relative_path) {
                return Err(SandboxError {
                    kind: SandboxErrorKind::OwnershipViolation,
                    path: violation.to_string(),
                });
            }
        }

        Ok(())
    }

    pub fn root(&self) -> &Path {
        &self.root
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use tempfile::tempdir;

    #[test]
    fn resolve_valid_relative_path() {
        let dir = tempdir().unwrap();
        fs::write(dir.path().join("hello.txt"), "hi").unwrap();
        let sandbox = Sandbox::new(dir.path().to_path_buf());
        let resolved = sandbox.resolve_path("hello.txt").unwrap();
        assert!(resolved.starts_with(dir.path()));
        assert!(resolved.ends_with("hello.txt"));
    }

    #[test]
    fn reject_path_escape_via_dotdot() {
        let dir = tempdir().unwrap();
        let sandbox = Sandbox::new(dir.path().to_path_buf());
        let result = sandbox.resolve_path("../etc/passwd");
        assert!(result.is_err());
        assert_eq!(result.unwrap_err().kind, SandboxErrorKind::PathEscapesRoot);
    }

    #[test]
    fn reject_absolute_path() {
        let dir = tempdir().unwrap();
        let sandbox = Sandbox::new(dir.path().to_path_buf());
        let result = sandbox.resolve_path("/etc/passwd");
        assert!(result.is_err());
        assert_eq!(result.unwrap_err().kind, SandboxErrorKind::PathEscapesRoot);
    }

    #[test]
    fn read_only_sandbox_blocks_writes() {
        let dir = tempdir().unwrap();
        let sandbox = Sandbox::read_only(dir.path().to_path_buf());
        assert!(!sandbox.can_write(dir.path()));
        assert!(sandbox.can_read(dir.path()));
    }

    #[test]
    fn resolve_nonexistent_file_for_writing() {
        let dir = tempdir().unwrap();
        let sandbox = Sandbox::new(dir.path().to_path_buf());
        let resolved = sandbox.resolve_path("new_file.txt").unwrap();
        assert!(resolved.starts_with(dir.path()));
    }

    #[test]
    fn resolve_nested_nonexistent_path() {
        let dir = tempdir().unwrap();
        let sandbox = Sandbox::new(dir.path().to_path_buf());
        let resolved = sandbox.resolve_path("src/lib.rs");
        assert!(resolved.is_ok());
    }

    #[test]
    fn reject_symlink_escape() {
        let dir = tempdir().unwrap();
        let outside = tempdir().unwrap();
        fs::write(outside.path().join("secret.txt"), "secret").unwrap();
        std::os::unix::fs::symlink(outside.path(), dir.path().join("escape_link")).unwrap();
        let sandbox = Sandbox::new(dir.path().to_path_buf());
        let result = sandbox.resolve_path("escape_link/secret.txt");
        assert!(result.is_err());
        assert_eq!(result.unwrap_err().kind, SandboxErrorKind::PathEscapesRoot);
    }

    #[test]
    fn ownership_allows_owned_file() {
        let dir = tempdir().unwrap();
        let ownership = OwnershipMap::from_toml(
            "[ownership]\n\"src/components/**\" = \"frontend\"\n\"src/api/**\" = \"backend\"\n",
        )
        .unwrap();
        let sandbox =
            Sandbox::with_ownership(dir.path().to_path_buf(), "frontend".into(), ownership);
        assert!(sandbox.check_write("src/components/Button.tsx").is_ok());
    }

    #[test]
    fn ownership_blocks_unowned_file() {
        let dir = tempdir().unwrap();
        let ownership = OwnershipMap::from_toml(
            "[ownership]\n\"src/components/**\" = \"frontend\"\n\"src/api/**\" = \"backend\"\n",
        )
        .unwrap();
        let sandbox =
            Sandbox::with_ownership(dir.path().to_path_buf(), "backend".into(), ownership);
        let result = sandbox.check_write("src/components/Button.tsx");
        assert!(result.is_err());
        let err = result.unwrap_err();
        assert_eq!(err.kind, SandboxErrorKind::OwnershipViolation);
        assert!(err.to_string().contains("OWNERSHIP VIOLATION"));
        assert!(err.to_string().contains("@frontend"));
    }

    #[test]
    fn ownership_not_configured_allows_all() {
        let dir = tempdir().unwrap();
        let sandbox = Sandbox::new(dir.path().to_path_buf());
        // No ownership map → no ownership check → allowed
        assert!(sandbox.check_write("any/file.rs").is_ok());
    }

    #[test]
    fn read_only_sandbox_check_write_fails() {
        let dir = tempdir().unwrap();
        let sandbox = Sandbox::read_only(dir.path().to_path_buf());
        let result = sandbox.check_write("any/file.rs");
        assert!(result.is_err());
        assert_eq!(result.unwrap_err().kind, SandboxErrorKind::NotWritable);
    }
}
