use std::path::PathBuf;
use std::sync::Arc;

use chrono::Utc;
use sha2::{Digest, Sha256};
use swx_core::agent::{AgentId, AgentState};
use swx_core::config::LibraryConfig;
use swx_core::id::TaskId;
use swx_core::message::{Message, MessageKind, MessagePayload};
use swx_llm::gateway::LlmGateway;
use swx_llm::provider::{ChatEvent, ChatMessage, Role};
use swx_store::library::LibraryEntryRow;
use tokio_stream::StreamExt;
use ulid::Ulid;

use crate::actor::Actor;
use crate::gatekeeper::SharedStore;

pub struct LibraryCurator {
    state: AgentState,
    gateway: Arc<LlmGateway>,
    store: SharedStore,
    library_path: PathBuf,
    config: LibraryConfig,
}

impl LibraryCurator {
    pub fn new(
        gateway: Arc<LlmGateway>,
        store: SharedStore,
        library_path: PathBuf,
        config: LibraryConfig,
    ) -> anyhow::Result<Self> {
        // Create library directory structure per spec
        std::fs::create_dir_all(&library_path)?;
        std::fs::create_dir_all(library_path.join("scaffolds"))?;
        std::fs::create_dir_all(library_path.join("skills"))?;
        std::fs::create_dir_all(library_path.join("patterns"))?;
        std::fs::create_dir_all(library_path.join("principles"))?;
        std::fs::create_dir_all(library_path.join("entries"))?;

        Ok(Self {
            state: AgentState::Idle,
            gateway,
            store,
            library_path,
            config,
        })
    }
}

#[async_trait::async_trait]
impl Actor for LibraryCurator {
    fn id(&self) -> AgentId {
        AgentId::LibraryCurator
    }

    fn state(&self) -> AgentState {
        self.state
    }

    async fn handle(&mut self, msg: Message) -> anyhow::Result<Vec<Message>> {
        let (trigger, project_id) = match &msg.payload {
            MessagePayload::LibraryCurateRequest { trigger, project_id } => {
                (trigger.clone(), project_id.clone())
            }
            _ => {
                self.state = AgentState::Idle;
                return Ok(vec![]);
            }
        };

        let task_id = msg.task_ref;
        tracing::info!(task = %task_id, trigger = %trigger, "LibraryCurator processing request");
        self.state = AgentState::Executing;

        // Phase 1: Promote unpromoted evolutions to library
        let promoted = match self.phase_promote().await {
            Ok(n) => n,
            Err(e) => {
                tracing::warn!(error = %e, "phase_promote failed");
                0
            }
        };

        // Phase 2: Resolve conflicts (stub — Task 8)
        let conflicts_resolved = match self.phase_resolve_conflicts().await {
            Ok(n) => n,
            Err(e) => {
                tracing::warn!(error = %e, "phase_resolve_conflicts failed");
                0
            }
        };

        // Phase 3: Adopt and distill (stub — Task 8)
        let (adopted, principles_created) = match self.phase_adopt_and_distill(&project_id).await {
            Ok(pair) => pair,
            Err(e) => {
                tracing::warn!(error = %e, "phase_adopt_and_distill failed");
                (0, 0)
            }
        };

        tracing::info!(
            promoted = promoted,
            adopted = adopted,
            principles_created = principles_created,
            conflicts_resolved = conflicts_resolved,
            "LibraryCurator complete"
        );

        self.state = AgentState::Idle;

        Ok(vec![Message::new(
            AgentId::LibraryCurator,
            AgentId::Conductor,
            MessageKind::LibraryCurateComplete,
            task_id,
            MessagePayload::LibraryCurateComplete {
                promoted,
                adopted,
                principles_created,
                conflicts_resolved,
            },
        )])
    }
}

impl LibraryCurator {
    /// Phase 1: Scan unpromoted evolutions, score them, and create library entries.
    async fn phase_promote(&self) -> anyhow::Result<u32> {
        let evolutions = {
            let store = self.store.lock().await;
            store.find_unpromoted_evolutions()?
        };

        if evolutions.is_empty() {
            tracing::debug!("no unpromoted evolutions found");
            return Ok(0);
        }

        let mut promoted_count = 0u32;
        let now = Utc::now().to_rfc3339();

        for evo in &evolutions {
            // Compute evidence score from pre/post score delta
            let evidence_score = if let Some(post) = evo.post_score {
                (post - evo.pre_score).max(0.0)
            } else {
                // No post score: use pre_score as a baseline, scaled down
                evo.pre_score * 0.5
            };

            // Skip if below minimum evidence threshold
            if evidence_score < self.config.min_evidence_score {
                tracing::debug!(
                    evo_id = %evo.id,
                    evidence = evidence_score,
                    min = self.config.min_evidence_score,
                    "skipping evolution: below evidence threshold"
                );
                // Mark as project-specific so it won't be reconsidered
                let store = self.store.lock().await;
                if let Err(e) = store.mark_evolution_project_specific(&evo.id) {
                    tracing::warn!(error = %e, evo_id = %evo.id, "failed to mark as project-specific");
                }
                continue;
            }

            // Score generalizability via LLM
            let generalizability_score = self
                .score_generalizability(evo)
                .await
                .unwrap_or(0.0);

            if generalizability_score < self.config.min_generalizability {
                tracing::debug!(
                    evo_id = %evo.id,
                    generalizability = generalizability_score,
                    min = self.config.min_generalizability,
                    "marking evolution project-specific: below generalizability threshold"
                );
                let store = self.store.lock().await;
                if let Err(e) = store.mark_evolution_project_specific(&evo.id) {
                    tracing::warn!(error = %e, evo_id = %evo.id, "failed to mark as project-specific");
                }
                continue;
            }

            // Parse context_tags from generalizability response (or use empty JSON object)
            let context_tags = "{}".to_string();

            // Compute content hash for deduplication
            let content_hash = self.compute_content_hash(&evo.diff);

            // Build source_evolution_ids JSON array
            let source_evolution_ids = format!("[\"{}\"]", evo.id);

            let entry_id = Ulid::new().to_string();
            let project_id = evo.project_id.clone().unwrap_or_default();

            // Determine initial status: candidate vs promoted based on cross-project evidence
            let status = {
                let store = self.store.lock().await;
                let cross_project_count = store
                    .count_cross_project_evolutions(&evo.kind, &evo.target)
                    .unwrap_or(0);
                if cross_project_count >= self.config.min_projects_for_promotion as i64 {
                    "promoted"
                } else {
                    "candidate"
                }
            };

            let promoted_at = if status == "promoted" {
                Some(now.clone())
            } else {
                None
            };

            let entry = LibraryEntryRow {
                id: entry_id.clone(),
                kind: evo.kind.clone(),
                target: evo.target.clone(),
                context_tags,
                content_hash: content_hash.clone(),
                source_project_id: project_id.clone(),
                source_evolution_ids,
                evidence_score,
                generalizability_score,
                adoption_count: 0,
                status: status.to_string(),
                promoted_at,
                created_at: now.clone(),
            };

            // Write library artifact to filesystem
            if let Err(e) = self.write_library_artifact(&entry, &evo.diff) {
                tracing::warn!(error = %e, entry_id = %entry_id, "failed to write library artifact");
            }

            // Insert into store
            {
                let store = self.store.lock().await;
                if let Err(e) = store.insert_library_entry(&entry) {
                    tracing::error!(error = %e, entry_id = %entry_id, "failed to insert library entry");
                    continue;
                }
            }

            promoted_count += 1;
            tracing::info!(
                entry_id = %entry_id,
                evo_id = %evo.id,
                evidence = evidence_score,
                generalizability = generalizability_score,
                "promoted evolution to library"
            );
        }

        Ok(promoted_count)
    }

    /// Score an evolution's generalizability using the LLM.
    /// Returns a score between 0.0 and 1.0.
    async fn score_generalizability(
        &self,
        evo: &swx_store::evolutions::EvolutionRow,
    ) -> anyhow::Result<f64> {
        let prompt = format!(
            "Evaluate how generalizable this evolution is across different projects.\n\n\
             Kind: {}\n\
             Target: {}\n\
             Reason: {}\n\
             Diff:\n{}\n\n\
             Respond with JSON only:\n\
             {{\"score\": <0.0-1.0>, \"reasoning\": \"...\", \
             \"context_tags\": {{\"languages\": [...], \"frameworks\": [...], \"project_types\": [...]}}}}",
            evo.kind, evo.target, evo.reason, evo.diff
        );

        let messages = vec![
            ChatMessage::new(Role::System, GENERALIZABILITY_SYSTEM_PROMPT),
            ChatMessage::new(Role::User, prompt),
        ];

        let mut full_response = String::new();

        let stream = self
            .gateway
            .chat(&self.id(), "library-curate", &messages, &[])
            .await?;

        tokio::pin!(stream);
        while let Some(event) = stream.next().await {
            match event {
                ChatEvent::TextDelta(text) => full_response.push_str(&text),
                ChatEvent::Done {
                    input_tokens,
                    output_tokens,
                    ..
                } => {
                    self.gateway
                        .record_usage("library-curate", input_tokens, output_tokens)
                        .await;
                }
                ChatEvent::Error(e) => {
                    tracing::error!(error = %e, "LLM error during generalizability scoring");
                }
                _ => {}
            }
        }

        parse_generalizability_score(&full_response)
    }

    /// Compute a SHA-256 content hash for deduplication.
    fn compute_content_hash(&self, content: &str) -> String {
        let mut hasher = Sha256::new();
        hasher.update(content.as_bytes());
        format!("{:x}", hasher.finalize())
    }

    /// Write a library entry artifact to the filesystem.
    fn write_library_artifact(
        &self,
        entry: &LibraryEntryRow,
        diff: &str,
    ) -> anyhow::Result<()> {
        let entry_dir = self.library_path.join("entries").join(&entry.id);
        std::fs::create_dir_all(&entry_dir)?;

        let artifact = serde_json::json!({
            "id": entry.id,
            "kind": entry.kind,
            "target": entry.target,
            "context_tags": entry.context_tags,
            "content_hash": entry.content_hash,
            "source_project_id": entry.source_project_id,
            "evidence_score": entry.evidence_score,
            "generalizability_score": entry.generalizability_score,
            "created_at": entry.created_at,
            "diff": diff,
        });

        std::fs::write(
            entry_dir.join("entry.json"),
            serde_json::to_string_pretty(&artifact)?,
        )?;

        Ok(())
    }

    /// Phase 2: Resolve conflicts between library entries.
    /// Stub — will be implemented in Task 8.
    async fn phase_resolve_conflicts(&self) -> anyhow::Result<u32> {
        Ok(0)
    }

    /// Phase 3: Adopt library entries into a project and distill principles.
    /// Stub — will be implemented in Task 8.
    async fn phase_adopt_and_distill(&self, _project_id: &str) -> anyhow::Result<(u32, u32)> {
        Ok((0, 0))
    }
}

const GENERALIZABILITY_SYSTEM_PROMPT: &str = "\
You are an expert at evaluating software evolution patterns for cross-project applicability. \
Given an evolution (change) applied to a project, score how generalizable it is (0.0 = project-specific, 1.0 = universal). \
Output ONLY valid JSON: {\"score\": <float>, \"reasoning\": \"<string>\", \
\"context_tags\": {\"languages\": [...], \"frameworks\": [...], \"project_types\": [...]}}";

fn parse_generalizability_score(text: &str) -> anyhow::Result<f64> {
    let trimmed = text.trim();

    // Try direct JSON parse
    let parsed: serde_json::Value = if let Ok(v) = serde_json::from_str(trimmed) {
        v
    } else {
        // Try to extract JSON from the response
        if let (Some(start), Some(end)) = (trimmed.find('{'), trimmed.rfind('}')) {
            serde_json::from_str(&trimmed[start..=end])?
        } else {
            anyhow::bail!("no JSON object found in response");
        }
    };

    let score = parsed
        .get("score")
        .and_then(|v| v.as_f64())
        .ok_or_else(|| anyhow::anyhow!("missing 'score' field in generalizability response"))?;

    Ok(score.clamp(0.0, 1.0))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::Arc;
    use swx_llm::gateway::LlmGateway;
    use swx_llm::mock::{MockProvider, MockResponse};
    use swx_store::db::Store;
    use swx_store::evolutions::EvolutionRow;
    use tokio::sync::Mutex;

    fn mock_gateway() -> Arc<LlmGateway> {
        let json_response = r#"{"score": 0.8, "reasoning": "Generally applicable", "context_tags": {"languages": ["rust"], "frameworks": [], "project_types": ["backend"]}}"#;
        let mut gw = LlmGateway::new("mock".into(), None);
        let mock = Arc::new(
            MockProvider::new(vec![MockResponse::text(json_response)]).with_cycling(true),
        );
        gw.add_provider("mock", mock);
        Arc::new(gw)
    }

    fn make_shared_store() -> SharedStore {
        let store = Store::open_in_memory().expect("in-memory store");
        Arc::new(Mutex::new(store))
    }

    fn make_evolution(id: &str, project_id: Option<&str>, pre_score: f64, post_score: Option<f64>) -> EvolutionRow {
        EvolutionRow {
            id: id.to_string(),
            kind: "skill_edit".to_string(),
            target: "code-verify".to_string(),
            diff: "- old line\n+ new line".to_string(),
            reason: "improve verification".to_string(),
            source_episodes: "[]".to_string(),
            safety_tier: "auto_apply".to_string(),
            status: "applied".to_string(),
            pre_score,
            post_score,
            created_at: "2026-03-15T00:00:00Z".to_string(),
            applied_at: None,
            project_id: project_id.map(|s| s.to_string()),
            project_specific: false,
        }
    }

    #[test]
    fn test_library_curator_id() {
        let gw = mock_gateway();
        let store = make_shared_store();
        let tmp = tempfile::tempdir().unwrap();
        let config = LibraryConfig::default();

        let curator = LibraryCurator::new(gw, store, tmp.path().to_path_buf(), config).unwrap();
        assert_eq!(curator.id(), AgentId::LibraryCurator);
        assert_eq!(curator.state(), AgentState::Idle);
    }

    #[tokio::test]
    async fn test_phase_promote_no_evolutions() {
        let gw = mock_gateway();
        let store = make_shared_store();
        let tmp = tempfile::tempdir().unwrap();
        let config = LibraryConfig::default();

        let curator = LibraryCurator::new(gw, store, tmp.path().to_path_buf(), config).unwrap();
        let count = curator.phase_promote().await.unwrap();
        assert_eq!(count, 0, "no evolutions should yield 0 promoted");
    }

    #[tokio::test]
    async fn test_phase_promote_creates_candidate() {
        let gw = mock_gateway();
        let store = make_shared_store();
        let tmp = tempfile::tempdir().unwrap();

        // Config with low thresholds so the test evolution passes
        let mut config = LibraryConfig::default();
        config.min_evidence_score = 0.05;
        config.min_generalizability = 0.5;

        // Insert an evolution that should be promoted (evidence = post - pre = 0.9 - 0.6 = 0.3)
        {
            let s = store.lock().await;
            let evo = make_evolution("evo-test-1", Some("proj-alpha"), 0.6, Some(0.9));
            s.insert_evolution(&evo).unwrap();
        }

        let curator = LibraryCurator::new(gw, store.clone(), tmp.path().to_path_buf(), config).unwrap();
        let count = curator.phase_promote().await.unwrap();

        assert_eq!(count, 1, "one evolution should be promoted");

        // Verify the entry was inserted into the store
        let entries = {
            let s = store.lock().await;
            s.list_library_entries_by_status("candidate", 10).unwrap()
        };
        assert_eq!(entries.len(), 1);
        assert_eq!(entries[0].source_project_id, "proj-alpha");
        assert_eq!(entries[0].kind, "skill_edit");

        // Verify the artifact was written to disk
        let entries_dir = tmp.path().join("entries");
        assert!(entries_dir.exists(), "entries directory should exist");
        let mut found_entry_dir = false;
        for entry_result in std::fs::read_dir(&entries_dir).unwrap() {
            let dir = entry_result.unwrap();
            let entry_json = dir.path().join("entry.json");
            if entry_json.exists() {
                found_entry_dir = true;
                break;
            }
        }
        assert!(found_entry_dir, "entry.json artifact should be written");
    }

    #[test]
    fn test_compute_content_hash_deterministic() {
        let gw = mock_gateway();
        let store = make_shared_store();
        let tmp = tempfile::tempdir().unwrap();
        let config = LibraryConfig::default();

        let curator = LibraryCurator::new(gw, store, tmp.path().to_path_buf(), config).unwrap();

        let content = "- old line\n+ new line";
        let hash1 = curator.compute_content_hash(content);
        let hash2 = curator.compute_content_hash(content);

        assert_eq!(hash1, hash2, "hashes must be deterministic");
        assert_eq!(hash1.len(), 64, "SHA-256 hex should be 64 chars");

        // Different content yields different hash
        let hash3 = curator.compute_content_hash("different content");
        assert_ne!(hash1, hash3, "different content must yield different hash");
    }
}
