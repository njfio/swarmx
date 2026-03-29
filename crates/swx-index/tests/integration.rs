use std::sync::Arc;

use swx_index::embed::MockProvider;
use swx_index::indexer::IndexConfig;
use swx_index::search::SearchType;
use swx_index::{EmbeddingProvider, RepoIndex};

#[tokio::test]
async fn test_end_to_end_index_and_search() {
    let src_dir = tempfile::tempdir().unwrap();
    let db_dir = tempfile::tempdir().unwrap();

    // Create a small multi-file project.
    std::fs::write(
        src_dir.path().join("calculator.rs"),
        r#"
fn add(a: i32, b: i32) -> i32 {
    a + b
}

fn subtract(a: i32, b: i32) -> i32 {
    a - b
}

fn multiply(a: i32, b: i32) -> i32 {
    a * b
}
"#,
    )
    .unwrap();

    std::fs::write(
        src_dir.path().join("formatter.rs"),
        r#"
fn format_result(value: i32) -> String {
    format!("The answer is: {value}")
}

fn format_error(msg: &str) -> String {
    format!("Error: {msg}")
}
"#,
    )
    .unwrap();

    std::fs::write(
        src_dir.path().join("utils.py"),
        r#"
def parse_input(text):
    return int(text.strip())

def validate_range(value, min_val, max_val):
    return min_val <= value <= max_val
"#,
    )
    .unwrap();

    let embedder = Arc::new(MockProvider::new(128));
    let config = IndexConfig {
        max_tokens: 512,
        batch_size: 64,
        db_path: db_dir.path().to_path_buf(),
    };

    // Index the project.
    let index = RepoIndex::new(src_dir.path().to_path_buf(), embedder, config)
        .await
        .unwrap();

    let stats = index.index_full().await.unwrap();
    assert_eq!(stats.files_indexed, 3, "should index all 3 files");
    assert!(stats.chunks_created >= 3, "should create at least 3 chunks");
    assert!(stats.errors.is_empty(), "no errors: {:?}", stats.errors);

    // Search returns results.
    let results = index
        .search("add subtract multiply", 10, None)
        .await
        .unwrap();
    assert!(!results.is_empty(), "should find results");
    assert_eq!(results[0].search_type, SearchType::Semantic);

    // Language filter works.
    let rust_results = index
        .search("function", 10, Some(swx_index::Language::Rust))
        .await
        .unwrap();
    for r in &rust_results {
        // All Rust results should be from .rs files
        assert!(
            r.file.to_str().unwrap().ends_with(".rs"),
            "expected Rust file, got {:?}",
            r.file
        );
    }

    // Chunk count matches.
    let count = index.chunk_count().await.unwrap();
    assert_eq!(count, stats.chunks_created);

    // Incremental re-index.
    std::fs::write(
        src_dir.path().join("calculator.rs"),
        "fn divide(a: i32, b: i32) -> i32 {\n    a / b\n}\n",
    )
    .unwrap();

    index
        .index_file(&src_dir.path().join("calculator.rs"))
        .await
        .unwrap();

    // File deletion.
    index
        .remove_file(&src_dir.path().join("utils.py"))
        .await
        .unwrap();

    let final_count = index.chunk_count().await.unwrap();
    assert!(final_count > 0, "should still have chunks");
}

/// Test with real Voyage API (requires VOYAGE_API_KEY env var).
#[tokio::test]
#[ignore]
async fn test_voyage_embedding() {
    let api_key = std::env::var("VOYAGE_API_KEY").expect("VOYAGE_API_KEY not set");
    let provider = swx_index::embed::VoyageProvider::new(api_key);

    let texts = vec!["fn hello_world() { println!(\"hello\"); }".to_string()];
    let vectors: Vec<Vec<f32>> = provider.embed(&texts).await.unwrap();

    assert_eq!(vectors.len(), 1);
    assert_eq!(vectors[0].len(), 1024);

    // Verify unit-ish length (Voyage vectors are normalized).
    let norm: f32 = vectors[0].iter().map(|x| x * x).sum::<f32>().sqrt();
    assert!(
        (norm - 1.0).abs() < 0.1,
        "expected roughly unit vector, got norm={norm}"
    );
}
