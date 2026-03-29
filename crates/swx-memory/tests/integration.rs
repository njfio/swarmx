use std::sync::Arc;

use swx_index::embed::{EmbeddingProvider, MockProvider};
use swx_memory::*;

#[tokio::test]
async fn test_end_to_end_memory_cycle() {
    let store = swx_store::StoreProxy::new_in_memory().unwrap();
    let embedder = Arc::new(MockProvider::new(128));
    let db_dir = tempfile::tempdir().unwrap();
    let skills_dir = tempfile::tempdir().unwrap();

    // Create a skill directory.
    let skill_path = skills_dir.path().join("code-verify");
    std::fs::create_dir_all(&skill_path).unwrap();
    std::fs::write(
        skill_path.join("SKILL.md"),
        "---\nname: code-change-verification\ndescription: Run lint and test\nowner: tester\ntrigger: code_changed\n---\n\n# Verification\nRun all checks.",
    ).unwrap();

    let mem = MemoryStore::new(
        store.clone(),
        embedder.clone(),
        db_dir.path(),
        skills_dir.path(),
        None,
    )
    .await
    .unwrap();

    // 1. Verify skill loaded.
    assert_eq!(mem.skills().count(), 1);
    let skill = mem.skills().get("code-verify").unwrap();
    assert_eq!(skill.name, "code-change-verification");

    // 2. Record multiple episodes.
    for i in 0..4 {
        let ep = EpisodicMemory {
            id: format!("ep-{i}"),
            task_id: format!("task-{i}"),
            agent_id: "backend".to_string(),
            project_id: "proj-1".to_string(),
            outcome: if i < 3 {
                Outcome::Pass
            } else {
                Outcome::Fail {
                    reason: "type error".into(),
                    stage: "compile".into(),
                }
            },
            what_worked: vec!["TDD".to_string()],
            what_failed: if i == 3 {
                vec!["forgot types".to_string()]
            } else {
                vec![]
            },
            root_cause: if i == 3 {
                Some("missing generics".into())
            } else {
                None
            },
            strategy_for_next: None,
            generalizable_lesson: Some("always annotate generic types".to_string()),
            tools_used: vec!["write_file".to_string(), "run_command".to_string()],
            skills_invoked: vec!["code-verify".to_string()],
            tokens_used: 1000 + i as u64 * 100,
            duration_ms: 5000,
            consolidated: false,
            created_at: chrono::Utc::now(),
        };
        mem.episodic().record(&ep).await.unwrap();
    }

    assert_eq!(mem.episodic().count().await.unwrap(), 4);

    // 3. Check recent episodes.
    let recent = mem.episodic().recent("backend", "proj-1", 2).await.unwrap();
    assert_eq!(recent.len(), 2);

    // 4. Run consolidation.
    let pattern_count = mem.run_consolidation().await.unwrap();
    assert!(pattern_count >= 1, "should create at least 1 pattern");

    // 5. All episodes marked consolidated.
    let uncons = mem.episodic().unconsolidated().await.unwrap();
    assert!(uncons.is_empty());

    // 6. Search semantic memory.
    let query_vec = embedder
        .embed_query("generic type annotations")
        .await
        .unwrap();
    let hits = mem.semantic().search(&query_vec, 5, None).await.unwrap();
    assert!(!hits.is_empty(), "should find the consolidated pattern");
    assert!(hits[0].score > 0.0);

    // 7. Context assembly.
    let ctx = mem
        .context_for_task(
            "implement a new feature with generics",
            "backend",
            "proj-1",
            3,
            5,
        )
        .await
        .unwrap();

    assert!(!ctx.episodes.is_empty(), "should have recent episodes");
}
