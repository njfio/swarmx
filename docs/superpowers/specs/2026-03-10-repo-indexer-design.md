# Repo Indexer (Plan 4C) Design Spec

> Part of Plan 4: Code Intelligence. This spec covers the Repo Indexer only. Tree-sitter Layer (4A) and LSP Bridge (4B) are complete. Multi-Repo Context (4D) is a separate spec.

## 1. Goal

Add semantic code search to SwarmX via a new `swx-index` crate. The indexer chunks source files at tree-sitter symbol boundaries, embeds them via the Voyage Code 3 API, stores vectors in LanceDB, and provides a search API that agents use for context assembly.

## 2. Non-Goals

- Multi-repo context (Plan 4D — embeddings tagged with repo ID, cross-repo queries)
- Memory consolidation pipeline (semantic_memory, reflections, solutions tables)
- Skills or reflections vectorization

## 3. PRD Deviations

**Crate placement:** The PRD (section 21) places the indexer as `swx-intel/src/indexer.rs`. This spec creates a separate `swx-index` crate instead. Rationale: swx-intel is explicitly "standalone, no IO, no dependency on other swx crates" and adding LanceDB + HTTP client (for Voyage API) would violate that isolation. A separate crate preserves swx-intel's clean boundaries while depending on it for symbol extraction.

**Embedding queue:** PRD section 6.2 states "indexing operations are queued and retried" when Voyage API is unavailable. This spec uses simple retry-with-backoff per request instead of a persistent queue. Rationale: a durable queue requires either a separate service or SQLite-backed persistence, adding significant complexity for a rare failure mode. The daemon can schedule periodic re-index externally. A persistent queue can be added in a future iteration if needed.

## 4. Architecture

### 4.1 Crate: `swx-index`

New workspace crate. Depends on `swx-intel` for symbol extraction and `Language` enum.

```
crates/swx-index/
├── src/
│   ├── lib.rs         — RepoIndex facade, error types, re-exports
│   ├── chunk.rs       — Tree-sitter-aware code chunker
│   ├── embed.rs       — EmbeddingProvider trait, VoyageProvider, MockProvider
│   ├── store.rs       — LanceDB storage layer (code_chunks table)
│   ├── indexer.rs     — IndexPipeline: full + incremental indexing
│   ├── search.rs      — Semantic search + keyword fallback
│   └── watcher.rs     — File change listener, routes events to IndexPipeline
├── Cargo.toml
└── tests/
    └── integration.rs
```

### 4.2 Data Flow

```
                    ┌──────────┐
 Files on disk ───→ │ CodeIntel │ ───→ Vec<Symbol> (function/class boundaries)
                    └──────────┘
                         │
                         ▼
                    ┌──────────┐
                    │  Chunker  │ ───→ Vec<CodeChunk> (≤ max_tokens each)
                    └──────────┘
                         │
                         ▼
                    ┌───────────────────┐
                    │ EmbeddingProvider  │ ───→ Vec<Vec<f32>> (1024-dim)
                    └───────────────────┘
                         │
                         ▼
                    ┌──────────┐
                    │  LanceDB  │ ───→ code_chunks table (IVF_PQ index)
                    └──────────┘

 Query ───→ EmbeddingProvider.embed(query)
        ───→ LanceDB.search(vector, top_k)
        ───→ Vec<SearchResult>

 Fallback (embedding unavailable):
 Query ───→ CodeIntel.find_symbols(query) ───→ Vec<SearchResult>

 File watcher (incremental):
 notify event ───→ IndexWatcher ───→ IndexPipeline::index_file() / remove_file()
```

### 4.3 Dependency Graph

```
swx-index
  ├── swx-intel (symbol extraction, Language enum, CodeIntel)
  ├── lancedb (vector storage)
  ├── arrow / arrow-array (LanceDB requirement)
  ├── reqwest (Voyage API HTTP client)
  ├── tiktoken-rs (token counting for chunk limits)
  ├── notify + notify-debouncer-full (file watcher for incremental re-index)
  ├── tokio (async runtime)
  ├── serde / serde_json (serialization)
  └── tracing (logging)
```

## 5. Components

### 5.1 Chunker (`chunk.rs`)

Splits source files into chunks at symbol boundaries. Each chunk maps to one top-level symbol (function, struct, enum, trait, impl block, class, module-level constant). Nested symbols (methods inside impl/class) are included in their parent's chunk.

```rust
pub struct CodeChunk {
    pub file: PathBuf,
    pub start_line: usize,
    pub end_line: usize,
    pub content: String,
    pub symbol_name: Option<String>,
    pub symbol_kind: Option<SymbolKind>,
    pub language: Language,
    pub token_count: usize,
}

pub struct Chunker {
    max_tokens: usize,  // default 512
}

impl Chunker {
    pub fn new(max_tokens: usize) -> Self;

    /// Chunk a file using symbol boundaries from CodeIntel.
    /// Falls back to line-based splitting if no symbols found.
    pub fn chunk_file(
        &self,
        path: &Path,
        symbols: &[Symbol],
        source: &str,
    ) -> Vec<CodeChunk>;
}
```

**Chunking rules:**
1. Each top-level symbol becomes one chunk (or more if it exceeds `max_tokens`).
2. Symbols exceeding `max_tokens` are split at inner symbol boundaries first (e.g., methods within an impl block each become their own chunk). If a single inner symbol still exceeds `max_tokens`, it is split at line boundaries as a last resort.
3. Code between symbols (imports, module-level comments, blank lines) is attached to the next symbol's chunk. If there's no next symbol, it forms its own chunk.
4. Files with no symbols (e.g., config files, plain text) are split at line boundaries.

**Token counting:** Use `tiktoken-rs` with the `cl100k_base` encoding (same tokenizer family as modern LLMs). This gives a reasonable approximation for Voyage's tokenizer.

### 5.2 EmbeddingProvider (`embed.rs`)

Trait-based abstraction following the `LlmProvider` pattern from `swx-llm`.

```rust
#[async_trait]
pub trait EmbeddingProvider: Send + Sync {
    /// Embed one or more text chunks. Returns one vector per input.
    async fn embed(&self, texts: &[String]) -> Result<Vec<Vec<f32>>, EmbedError>;

    /// Dimensionality of the embedding vectors.
    fn dimensions(&self) -> usize;

    /// Model identifier string.
    fn model_name(&self) -> &str;
}

pub struct VoyageProvider {
    api_key: String,
    model: String,           // "voyage-code-3"
    dimensions: usize,       // 1024
    client: reqwest::Client,
    batch_delay: Duration,   // delay between API calls (rate limiting)
}

pub struct MockProvider {
    dimensions: usize,
}
```

**VoyageProvider behavior:**
- The `embed()` method internally batches texts into groups of up to 128 (Voyage API per-request limit).
- Retries failed requests with exponential backoff (3 attempts, 1s/2s/4s delays).
- Inserts `batch_delay` (default 100ms) between successive API calls to avoid rate limiting.
- Returns `EmbedError::ApiUnavailable` after exhausting retries.

**MockProvider:** Returns deterministic vectors (hash of input text normalized to unit length) for testing without API calls.

### 5.3 LanceDB Store (`store.rs`)

```rust
pub struct VectorStore {
    db: lancedb::Connection,
    table_name: String,  // "code_chunks"
    dimensions: usize,
}

/// Row stored in the code_chunks LanceDB table.
pub struct StoredChunk {
    pub id: String,            // ULID
    pub file: String,          // absolute path
    pub start_line: u32,
    pub end_line: u32,
    pub symbol: String,        // symbol name or "" if none
    pub symbol_kind: String,   // "Function", "Struct", etc. or ""
    pub language: String,      // "Rust", "TypeScript", etc.
    pub content: String,       // source text
    pub vector: Vec<f32>,      // embedding (1024-dim)
    pub updated_at: String,    // ISO 8601
}

/// Row returned from a vector search.
pub struct SearchHit {
    pub id: String,
    pub file: String,
    pub start_line: u32,
    pub end_line: u32,
    pub symbol: String,
    pub symbol_kind: String,
    pub language: String,
    pub content: String,
    pub distance: f32,  // L2 distance from query vector
}

impl VectorStore {
    /// Open (or create) the LanceDB database and code_chunks table.
    /// Creates an IVF_PQ index when the table has >= 256 rows.
    pub async fn open(db_path: &Path, dimensions: usize) -> Result<Self, IndexError>;

    pub async fn upsert(&self, chunks: &[StoredChunk]) -> Result<(), IndexError>;
    pub async fn delete_by_file(&self, file: &Path) -> Result<(), IndexError>;

    /// Vector similarity search. `filter` uses LanceDB SQL syntax,
    /// e.g., `"language = 'Rust'"` or `"file LIKE '%/src/%'"`.
    pub async fn search(
        &self,
        vector: &[f32],
        top_k: usize,
        filter: Option<&str>,
    ) -> Result<Vec<SearchHit>, IndexError>;

    pub async fn count(&self) -> Result<usize, IndexError>;

    /// Drop and recreate the table (used by full re-index).
    pub async fn reset(&self) -> Result<(), IndexError>;
}
```

**Storage path:** `{root}/.swx/vectors/` (per-project).

**Index type:** IVF_PQ as specified by PRD section 6.2. Created/rebuilt automatically when the table reaches 256+ rows (LanceDB's minimum for IVF). Below that threshold, brute-force search is used (fast enough for small repos).

**Schema migration:** `index_full()` calls `store.reset()` which drops and recreates the table. This ensures schema changes between versions are handled cleanly. Incremental re-indexing assumes the current schema.

### 5.4 IndexPipeline (`indexer.rs`)

Orchestrates the full indexing workflow. Owns `CodeIntel`, `Chunker`, `EmbeddingProvider`, and `VectorStore`.

```rust
pub struct IndexPipeline {
    intel: Arc<CodeIntel>,
    chunker: Chunker,
    embedder: Arc<dyn EmbeddingProvider>,
    store: VectorStore,
    batch_size: usize,   // chunks collected before calling embed()
}

impl IndexPipeline {
    pub async fn new(
        root: &Path,
        embedder: Arc<dyn EmbeddingProvider>,
        config: IndexConfig,
    ) -> Result<Self, IndexError>;

    /// Full index: reset store, walk all supported files, chunk, embed, store.
    /// Processes files in batches of `batch_size` chunks.
    /// On partial embedding failure: stores successfully-embedded chunks,
    /// reports the failure in IndexStats.errors, continues with remaining files.
    pub async fn index_full(&self) -> Result<IndexStats, IndexError>;

    /// Incremental: re-index a single changed file.
    /// Deletes old chunks for the file, then re-chunks and re-embeds.
    pub async fn index_file(&self, path: &Path) -> Result<(), IndexError>;

    /// Remove all chunks for a deleted file.
    pub async fn remove_file(&self, path: &Path) -> Result<(), IndexError>;

    /// Access the underlying CodeIntel instance.
    pub fn intel(&self) -> &Arc<CodeIntel>;

    /// Access the underlying VectorStore.
    pub fn store(&self) -> &VectorStore;

    /// Access the underlying EmbeddingProvider.
    pub fn embedder(&self) -> &Arc<dyn EmbeddingProvider>;
}

pub struct IndexConfig {
    pub max_tokens: usize,       // default 512
    pub batch_size: usize,       // default 64 — chunks collected before embed() call
    pub db_path: PathBuf,        // default: {root}/.swx/vectors
}

pub struct IndexStats {
    pub files_indexed: usize,
    pub chunks_created: usize,
    pub total_tokens: usize,
    pub errors: Vec<String>,     // files that failed to index
    pub duration: Duration,
}
```

**Batch semantics:** `IndexConfig.batch_size` (default 64) controls how many chunks are accumulated before calling `EmbeddingProvider::embed()`. The provider internally handles API-level batching (e.g., Voyage's 128-text limit). The config batch size should be <= the provider's API limit.

**Partial failure:** If embedding fails for a batch mid-index, the pipeline logs the error, records it in `IndexStats.errors`, and continues with the next batch. Successfully embedded chunks from earlier batches are already stored.

### 5.5 Search (`search.rs`)

Uses the pipeline's owned instances (accessed via accessor methods) rather than holding duplicate references.

```rust
pub struct SearchEngine<'a> {
    pipeline: &'a IndexPipeline,
}

pub struct SearchResult {
    pub file: PathBuf,
    pub start_line: usize,
    pub end_line: usize,
    pub content: String,
    pub symbol_name: Option<String>,
    pub score: f32,
    pub search_type: SearchType,
}

pub enum SearchType {
    Semantic,
    Keyword,
}

impl<'a> SearchEngine<'a> {
    pub fn new(pipeline: &'a IndexPipeline) -> Self;

    /// Semantic search. Falls back to keyword if embedding fails.
    /// Language filter is applied as a LanceDB SQL filter: `"language = 'Rust'"`.
    pub async fn search(
        &self,
        query: &str,
        top_k: usize,
        language_filter: Option<Language>,
    ) -> Result<Vec<SearchResult>, IndexError>;
}
```

### 5.6 IndexWatcher (`watcher.rs`)

Bridges filesystem events to the IndexPipeline for incremental re-indexing.

```rust
pub struct IndexWatcher {
    pipeline: Arc<IndexPipeline>,
    _watcher: notify_debouncer_full::Debouncer<...>,
}

impl IndexWatcher {
    /// Start watching `root` for file changes. On create/modify, calls
    /// `pipeline.index_file()`. On delete, calls `pipeline.remove_file()`.
    /// Uses 500ms debounce to batch rapid changes.
    /// Only processes files with supported Language extensions.
    pub fn start(
        root: &Path,
        pipeline: Arc<IndexPipeline>,
    ) -> Result<Self, IndexError>;

    pub fn stop(self);
}
```

This is separate from `swx-intel`'s file watcher (which handles parse cache updates). The index watcher specifically triggers embedding updates. Both can run concurrently — swx-intel's watcher updates the parse cache, then the index watcher re-chunks and re-embeds.

### 5.7 RepoIndex Facade (`lib.rs`)

Public entry point for consumers.

```rust
pub struct RepoIndex {
    pipeline: Arc<IndexPipeline>,
    watcher: Option<IndexWatcher>,
}

impl RepoIndex {
    /// Create a new RepoIndex. If `watch` is true, starts the file watcher
    /// for incremental re-indexing (per config `reindex_on_change`).
    pub async fn new(
        root: PathBuf,
        embedder: Arc<dyn EmbeddingProvider>,
        config: IndexConfig,
        watch: bool,
    ) -> Result<Self, IndexError>;

    pub async fn index_full(&self) -> Result<IndexStats, IndexError>;
    pub async fn index_file(&self, path: &Path) -> Result<(), IndexError>;
    pub async fn remove_file(&self, path: &Path) -> Result<(), IndexError>;
    pub async fn search(
        &self,
        query: &str,
        top_k: usize,
        language_filter: Option<Language>,
    ) -> Result<Vec<SearchResult>, IndexError>;
    pub async fn chunk_count(&self) -> Result<usize, IndexError>;
    pub async fn shutdown(self);
}
```

## 6. Error Types

```rust
#[derive(Debug, thiserror::Error)]
pub enum IndexError {
    #[error("embedding failed: {0}")]
    Embed(#[from] EmbedError),

    #[error("vector store error: {0}")]
    StoreError(String),

    #[error("intel error: {0}")]
    Intel(#[from] swx_intel::IntelError),

    #[error("watcher error: {0}")]
    WatcherError(String),

    #[error("io error: {0}")]
    Io(#[from] std::io::Error),
}

#[derive(Debug, thiserror::Error)]
pub enum EmbedError {
    #[error("API request failed: {0}")]
    RequestFailed(String),

    #[error("API unavailable after retries")]
    ApiUnavailable,

    #[error("invalid response: {0}")]
    InvalidResponse(String),
}
```

`IndexError::Embed` uses `#[from] EmbedError` for automatic conversion from embedding provider errors.

## 7. Configuration

From PRD section 20.1, integrated into `IndexConfig`:

```toml
# In .swx/project.toml or ~/.swx/config.toml
[indexer]
embedding_model = "voyage-code-3"    # model for VoyageProvider
chunk_max_tokens = 512               # max tokens per chunk
reindex_on_change = true             # auto re-index on file changes (enables watcher)
batch_size = 64                      # chunks per embedding API call
```

Environment variable: `VOYAGE_API_KEY` for VoyageProvider authentication.

**CLI integration:** `swx project init` triggers `index_full()` after project setup. `swx project index [--full]` provides manual re-indexing.

## 8. Testing Strategy

### Unit tests (no API, no LanceDB on disk)
- **chunk.rs:** Chunk splitting with mock symbols and source text. Tests:
  - Single function within max_tokens
  - Large function that needs line-based splitting
  - Large impl block split at method boundaries (inner symbol splitting)
  - Imports between functions (attached to next symbol)
  - File with no symbols (line-based fallback)
  - Nested methods included in parent chunk
- **embed.rs:** MockProvider returns deterministic vectors. VoyageProvider: test request construction and response parsing with mock HTTP.
- **search.rs:** Keyword fallback when embedding returns `EmbedError::ApiUnavailable`.

### Integration tests (LanceDB on tmpdir, MockProvider)
- **store.rs:** Open DB, upsert chunks, search by vector, delete by file, count, reset. Test concurrent read+write (upsert during search).
- **indexer.rs:** Full index of a temp directory with sample Rust/TS/Python files. Verify chunk count, content, and partial failure handling.
- **End-to-end:** Index sample project → search → verify relevant results returned with correct scores and metadata.

### Ignored integration tests (require Voyage API key)
- **embed.rs:** `#[ignore]` test that calls real Voyage API with `VOYAGE_API_KEY`.

## 9. File Walk Strategy

The indexer walks the project root, respecting the same exclusions as `swx-intel`:
- Skip `.git`, `target`, `node_modules`, `__pycache__`, `.worktrees`, `dist`, `build`
- Only process files with extensions matching supported `Language` variants
- Respect `.gitignore` patterns (via `ignore` crate or manual filtering)
- Skip files exceeding 100 KiB (same limit as swx-intel)

## 10. Graceful Degradation

When the Voyage API is unavailable:
1. `index_full()` / `index_file()`: Embedding batches that fail are recorded in `IndexStats.errors`. Successfully-embedded chunks from earlier batches are preserved. Callers can retry later.
2. `search()` falls back to keyword search via `CodeIntel::find_symbols()`. Results are marked with `SearchType::Keyword`.
3. Disk space exhaustion during LanceDB writes propagates as `IndexError::StoreError`. The pipeline does not attempt recovery — callers should free space and retry.

## 11. Future Integration Points

- **Plan 4D (Multi-Repo Context):** Add `repo_id` field to code_chunks table. Tag embeddings with repo ID for cross-repo scoped queries.
- **Conductor context assembly:** Agents call `RepoIndex::search()` to find relevant code before starting work. Priority: PRD section 11.4, priority #8 "files identified by code intelligence."
- **swx-memory crate:** Unifies SQLite + LanceDB into a single storage interface. When built, VectorStore may be refactored behind it.
