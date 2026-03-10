use std::path::Path;
use std::sync::mpsc;
use std::time::Duration;

use notify::RecursiveMode;
use notify_debouncer_full::{new_debouncer, DebounceEventResult, Debouncer, RecommendedCache};
use tracing::{debug, warn};

use crate::languages::Language;
use crate::parser::{FileCache, ParsedFile};
use crate::{IntelError, IntelResult};

/// Maximum file size we will parse (100 KiB).
const MAX_FILE_SIZE: u64 = 100 * 1024;

/// Watches a directory tree for file changes and keeps the parse cache up to date.
pub(crate) struct FileWatcher {
    _debouncer: Debouncer<notify::RecommendedWatcher, RecommendedCache>,
    _stop_tx: mpsc::Sender<()>,
}

impl FileWatcher {
    /// Start watching `root` recursively.  Changed files are re-parsed into `cache`.
    pub fn start(root: &Path, cache: FileCache) -> IntelResult<Self> {
        let (stop_tx, _stop_rx) = mpsc::channel::<()>();

        let cache_clone = cache.clone();

        let mut debouncer = new_debouncer(
            Duration::from_millis(300),
            None,
            move |result: DebounceEventResult| {
                Self::handle_events(result, &cache_clone);
            },
        )
        .map_err(|e| IntelError::WatcherError(format!("failed to create debouncer: {e}")))?;

        debouncer
            .watch(root, RecursiveMode::Recursive)
            .map_err(|e| IntelError::WatcherError(format!("failed to watch {}: {e}", root.display())))?;

        debug!("file watcher started on {}", root.display());

        Ok(Self {
            _debouncer: debouncer,
            _stop_tx: stop_tx,
        })
    }

    fn handle_events(result: DebounceEventResult, cache: &FileCache) {
        let events = match result {
            Ok(events) => events,
            Err(errors) => {
                for e in errors {
                    warn!("watcher error: {e}");
                }
                return;
            }
        };

        for debounced in events {
            let kind = debounced.event.kind;
            for path in debounced.event.paths {
                Self::handle_single_event(kind, &path, cache);
            }
        }
    }

    fn handle_single_event(
        kind: notify::EventKind,
        path: &Path,
        cache: &FileCache,
    ) {
        use notify::EventKind;

        match kind {
            EventKind::Create(_) | EventKind::Modify(_) => {
                // Skip directories
                if path.is_dir() {
                    return;
                }

                // Skip files with unsupported extensions
                let language = match Language::from_extension(path) {
                    Some(lang) => lang,
                    None => return,
                };

                // Skip files that are too large
                if let Ok(meta) = std::fs::metadata(path) {
                    if meta.len() > MAX_FILE_SIZE {
                        debug!("skipping large file: {}", path.display());
                        return;
                    }
                }

                // Read the file and parse it
                let source = match std::fs::read_to_string(path) {
                    Ok(s) => s,
                    Err(e) => {
                        warn!("failed to read {}: {e}", path.display());
                        return;
                    }
                };

                // Parse with incremental reparse support
                let mut ts_parser = tree_sitter::Parser::new();
                if ts_parser.set_language(&language.grammar()).is_err() {
                    warn!("failed to set language for {}", path.display());
                    return;
                }

                let canonical = match path.canonicalize() {
                    Ok(p) => p,
                    Err(_) => path.to_path_buf(),
                };

                let old_tree = {
                    let c = cache.read().unwrap();
                    c.get(&canonical).map(|pf| pf.tree.clone())
                };

                let tree = match ts_parser.parse(&source, old_tree.as_ref()) {
                    Some(t) => t,
                    None => {
                        warn!("tree-sitter returned None for {}", path.display());
                        return;
                    }
                };

                let parsed = ParsedFile {
                    tree,
                    source,
                    language,
                };

                let mut c = cache.write().unwrap();
                c.insert(canonical, parsed);
                debug!("parsed {}", path.display());
            }
            EventKind::Remove(_) => {
                // Don't canonicalize — the file no longer exists
                let mut c = cache.write().unwrap();
                c.retain(|k, _| k != path);
                debug!("removed {} from cache", path.display());
            }
            _ => {}
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;
    use std::thread;

    use crate::parser::Parser;

    #[test]
    fn test_watcher_detects_new_file() {
        let dir = tempfile::tempdir().unwrap();
        let parser = Parser::new();
        let cache = parser.cache();

        let _watcher = FileWatcher::start(dir.path(), cache.clone()).unwrap();

        // Create a supported file
        let file_path = dir.path().join("hello.rs");
        std::fs::write(&file_path, "fn hello() {}").unwrap();

        // Wait for debounce + processing
        thread::sleep(Duration::from_millis(1500));

        let c = cache.read().unwrap();
        let canonical = file_path.canonicalize().unwrap();
        assert!(
            c.contains_key(&canonical),
            "cache should contain the new file; keys: {:?}",
            c.keys().collect::<Vec<_>>()
        );
    }

    #[test]
    fn test_watcher_detects_modification() {
        let dir = tempfile::tempdir().unwrap();
        let parser = Parser::new();
        let cache = parser.cache();

        // Create file first
        let file_path = dir.path().join("mod.rs");
        std::fs::write(&file_path, "fn original() {}").unwrap();

        let _watcher = FileWatcher::start(dir.path(), cache.clone()).unwrap();

        // Wait a moment, then modify
        thread::sleep(Duration::from_millis(500));

        {
            let mut f = std::fs::OpenOptions::new()
                .write(true)
                .truncate(true)
                .open(&file_path)
                .unwrap();
            f.write_all(b"fn modified() { let x = 1; }").unwrap();
        }

        // Wait for debounce + processing
        thread::sleep(Duration::from_millis(1500));

        let c = cache.read().unwrap();
        let canonical = file_path.canonicalize().unwrap();
        let parsed = c.get(&canonical).expect("file should be in cache");
        assert!(
            parsed.source.contains("modified"),
            "source should contain updated content, got: {}",
            parsed.source
        );
    }
}
