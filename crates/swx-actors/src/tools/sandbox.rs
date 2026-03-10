use std::fmt;
use std::path::{Path, PathBuf};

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
}

impl fmt::Display for SandboxError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match &self.kind {
            SandboxErrorKind::PathEscapesRoot => write!(f, "path escapes sandbox root: {}", self.path),
            SandboxErrorKind::NotWritable => write!(f, "sandbox is read-only: {}", self.path),
            SandboxErrorKind::NotReadable => write!(f, "path is not readable: {}", self.path),
        }
    }
}

impl std::error::Error for SandboxError {}

pub struct Sandbox {
    root: PathBuf,
    writable: bool,
}

impl Sandbox {
    pub fn new(root: PathBuf) -> Self {
        Self { root, writable: true }
    }

    pub fn read_only(root: PathBuf) -> Self {
        Self { root, writable: false }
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

    pub fn root(&self) -> &Path {
        &self.root
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::tempdir;
    use std::fs;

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
}
