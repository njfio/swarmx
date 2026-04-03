use std::collections::HashMap;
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
use swx_store::library::{LibraryAdoptionRow, LibraryEntryRow, LibraryPrincipleRow};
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
            MessagePayload::LibraryCurateRequest {
                trigger,
                project_id,
            } => (trigger.clone(), project_id.clone()),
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

        // Phase 2: Resolve conflicts
        let conflicts_resolved = match self.phase_resolve_conflicts().await {
            Ok(n) => n,
            Err(e) => {
                tracing::warn!(error = %e, "phase_resolve_conflicts failed");
                0
            }
        };

        // Phase 3: Adopt and distill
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
        let evolutions = self.store.find_unpromoted_evolutions().await?;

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
                if let Err(e) = self.store.mark_evolution_project_specific(&evo.id).await {
                    tracing::warn!(error = %e, evo_id = %evo.id, "failed to mark as project-specific");
                }
                continue;
            }

            // Score generalizability via LLM
            let generalizability_score = self.score_generalizability(evo).await.unwrap_or(0.0);

            if generalizability_score < self.config.min_generalizability {
                tracing::debug!(
                    evo_id = %evo.id,
                    generalizability = generalizability_score,
                    min = self.config.min_generalizability,
                    "marking evolution project-specific: below generalizability threshold"
                );
                if let Err(e) = self.store.mark_evolution_project_specific(&evo.id).await {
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
                let cross_project_count = self
                    .store
                    .count_cross_project_evolutions(&evo.kind, &evo.target)
                    .await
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
                if let Err(e) = self.store.insert_library_entry(&entry).await {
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
        let model_name = self.gateway.model_for_agent(&self.id()).await;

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
                        .record_usage_for_agent(
                            "library-curate",
                            "library_curator",
                            &model_name,
                            input_tokens,
                            output_tokens,
                        )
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
    fn write_library_artifact(&self, entry: &LibraryEntryRow, diff: &str) -> anyhow::Result<()> {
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

    /// Read a library entry artifact from the filesystem.
    /// Returns the "diff" field from the entry.json, or empty string on failure.
    fn read_library_artifact(&self, entry: &LibraryEntryRow) -> String {
        let entry_path = self
            .library_path
            .join("entries")
            .join(&entry.id)
            .join("entry.json");
        match std::fs::read_to_string(&entry_path) {
            Ok(content) => match serde_json::from_str::<serde_json::Value>(&content) {
                Ok(v) => v
                    .get("diff")
                    .and_then(|d| d.as_str())
                    .unwrap_or("")
                    .to_string(),
                Err(_) => String::new(),
            },
            Err(_) => String::new(),
        }
    }

    /// Phase 2: Resolve conflicts between library entries.
    /// Groups promoted entries by (kind, target). For groups with 2+ entries with
    /// different content_hash, uses LLM to determine merge vs coexist.
    async fn phase_resolve_conflicts(&self) -> anyhow::Result<u32> {
        // Load all promoted entries
        let promoted = self
            .store
            .list_library_entries_by_status("promoted", 1000)
            .await?;

        if promoted.is_empty() {
            return Ok(0);
        }

        // Group by (kind, target)
        let mut groups: HashMap<(String, String), Vec<LibraryEntryRow>> = HashMap::new();
        for entry in promoted {
            let key = (entry.kind.clone(), entry.target.clone());
            groups.entry(key).or_default().push(entry);
        }

        let mut conflicts_resolved = 0u32;

        for ((kind, target), entries) in &groups {
            if entries.len() < 2 {
                continue;
            }

            // Check if there are entries with different content_hash (actual conflicts)
            let unique_hashes: std::collections::HashSet<&str> =
                entries.iter().map(|e| e.content_hash.as_str()).collect();

            if unique_hashes.len() < 2 {
                // All entries have the same content — no conflict
                continue;
            }

            tracing::info!(
                kind = %kind,
                target = %target,
                count = entries.len(),
                "conflict detected, resolving"
            );

            // Read content for conflict resolution
            let contents: Vec<(&LibraryEntryRow, String)> = entries
                .iter()
                .map(|e| (e, self.read_library_artifact(e)))
                .collect();

            // Ask LLM to determine merge or coexist
            match self.resolve_conflict(kind, target, &contents).await {
                Ok(ConflictResolution::Merge {
                    merged_content,
                    merged_tags,
                }) => {
                    let now = Utc::now().to_rfc3339();
                    let merged_hash = self.compute_content_hash(&merged_content);

                    // Compute merged evidence/generalizability scores (max of all entries)
                    let merged_evidence = entries
                        .iter()
                        .map(|e| e.evidence_score)
                        .fold(0.0_f64, f64::max);
                    let merged_generalizability = entries
                        .iter()
                        .map(|e| e.generalizability_score)
                        .fold(0.0_f64, f64::max);

                    // Use source_evolution_ids from all entries
                    let all_source_ids: Vec<String> = entries
                        .iter()
                        .flat_map(|e| {
                            serde_json::from_str::<Vec<String>>(&e.source_evolution_ids)
                                .unwrap_or_default()
                        })
                        .collect();
                    let source_evolution_ids =
                        serde_json::to_string(&all_source_ids).unwrap_or_else(|_| "[]".to_string());

                    let merged_entry = LibraryEntryRow {
                        id: Ulid::new().to_string(),
                        kind: kind.clone(),
                        target: target.clone(),
                        context_tags: merged_tags.clone(),
                        content_hash: merged_hash,
                        source_project_id: entries
                            .first()
                            .map(|e| e.source_project_id.clone())
                            .unwrap_or_default(),
                        source_evolution_ids,
                        evidence_score: merged_evidence,
                        generalizability_score: merged_generalizability,
                        adoption_count: 0,
                        status: "promoted".to_string(),
                        promoted_at: Some(now.clone()),
                        created_at: now.clone(),
                    };

                    // Write merged artifact
                    if let Err(e) = self.write_library_artifact(&merged_entry, &merged_content) {
                        tracing::warn!(error = %e, "failed to write merged library artifact");
                    }

                    // Insert merged entry
                    {
                        if let Err(e) = self.store.insert_library_entry(&merged_entry).await {
                            tracing::error!(error = %e, "failed to insert merged entry");
                            continue;
                        }
                    }

                    // Retire old entries and repoint adoptions
                    for old_entry in entries {
                        {
                            if let Err(e) = self
                                .store
                                .repoint_adoptions(&old_entry.id, &merged_entry.id)
                                .await
                            {
                                tracing::warn!(error = %e, old_id = %old_entry.id, "failed to repoint adoptions");
                            }
                            if let Err(e) = self
                                .store
                                .update_library_entry_status(&old_entry.id, "retired", None)
                                .await
                            {
                                tracing::warn!(error = %e, old_id = %old_entry.id, "failed to retire old entry");
                            }
                        }
                    }

                    conflicts_resolved += 1;
                    tracing::info!(
                        kind = %kind,
                        target = %target,
                        merged_id = %merged_entry.id,
                        "merged conflicting entries"
                    );
                }
                Ok(ConflictResolution::Coexist { tags_per_entry }) => {
                    // Update context_tags for each entry so they can coexist
                    for (entry, tags) in entries.iter().zip(tags_per_entry.iter()) {
                        if let Err(e) = self
                            .store
                            .update_library_entry_context_tags(&entry.id, tags)
                            .await
                        {
                            tracing::warn!(error = %e, entry_id = %entry.id, "failed to update context tags for coexistence");
                        }
                    }
                    conflicts_resolved += 1;
                    tracing::info!(kind = %kind, target = %target, "marked entries as coexisting with distinct context tags");
                }
                Err(e) => {
                    tracing::warn!(error = %e, kind = %kind, target = %target, "conflict resolution failed, skipping");
                }
            }
        }

        Ok(conflicts_resolved)
    }

    /// Calls the LLM to decide whether two or more conflicting entries should be merged or coexist.
    async fn resolve_conflict(
        &self,
        kind: &str,
        target: &str,
        entries: &[(&LibraryEntryRow, String)],
    ) -> anyhow::Result<ConflictResolution> {
        let entries_text: String = entries
            .iter()
            .enumerate()
            .map(|(i, (entry, diff))| {
                format!(
                    "Entry {} (id: {}, source_project: {}):\nDiff:\n{}\n",
                    i + 1,
                    entry.id,
                    entry.source_project_id,
                    diff
                )
            })
            .collect::<Vec<_>>()
            .join("\n---\n");

        let prompt = format!(
            "You are evaluating conflicting library entries for kind '{}', target '{}'.\n\n\
             These entries represent the same kind/target but have different content.\n\n\
             {}\n\n\
             Determine if these entries should be MERGED into a single unified entry, \
             or if they should COEXIST with distinct context tags (e.g. different languages/frameworks).\n\n\
             Respond with JSON only:\n\
             If mergeable: {{\"action\": \"merge\", \"merged_diff\": \"...\", \"context_tags\": \"{{}}\"}}\n\
             If contradictory: {{\"action\": \"coexist\", \"tags\": [\"{{...}}\", \"{{...}}\"]}}",
            kind, target, entries_text
        );

        let messages = vec![
            ChatMessage::new(Role::System, CONFLICT_RESOLUTION_SYSTEM_PROMPT),
            ChatMessage::new(Role::User, prompt),
        ];

        let task_id_str = "library-curate";
        let mut full_response = String::new();
        let model_name = self.gateway.model_for_agent(&self.id()).await;

        match self
            .gateway
            .chat(&self.id(), task_id_str, &messages, &[])
            .await
        {
            Ok(stream) => {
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
                                .record_usage_for_agent(
                                    task_id_str,
                                    "library_curator",
                                    &model_name,
                                    input_tokens,
                                    output_tokens,
                                )
                                .await;
                        }
                        ChatEvent::Error(e) => {
                            tracing::error!(error = %e, "LLM error in conflict resolution")
                        }
                        _ => {}
                    }
                }
            }
            Err(e) => return Err(e),
        }

        parse_conflict_resolution(&full_response, entries.len())
    }

    /// Phase 3: Adopt promoted library entries into a project and distill principles.
    async fn phase_adopt_and_distill(&self, project_id: &str) -> anyhow::Result<(u32, u32)> {
        // Find unadopted promoted entries for this project
        let unadopted = self
            .store
            .unadopted_entries_for_project(project_id, "promoted")
            .await?;

        let mut adopted_count = 0u32;
        let now = Utc::now().to_rfc3339();

        for entry in &unadopted {
            // Read the content from the artifact
            let content = self.read_library_artifact(entry);

            // Apply the entry based on kind
            let apply_result = match entry.kind.as_str() {
                "scaffold" | "scaffold_edit" => {
                    let dest = self
                        .library_path
                        .join(".swx")
                        .join("scaffolds")
                        .join(&entry.target);
                    self.apply_entry_to_path(&dest, &content)
                }
                "pattern" | "pattern_edit" => {
                    let dest = self
                        .library_path
                        .join(".swx")
                        .join("patterns")
                        .join(&entry.target);
                    self.apply_entry_to_path(&dest, &content)
                }
                _ => {
                    // For skill edits and other kinds, just record the adoption without writing files
                    Ok(())
                }
            };

            if let Err(e) = apply_result {
                tracing::warn!(
                    error = %e,
                    entry_id = %entry.id,
                    kind = %entry.kind,
                    "failed to apply library entry, still recording adoption"
                );
            }

            // Record the adoption
            let adoption = LibraryAdoptionRow {
                id: Ulid::new().to_string(),
                library_entry_id: entry.id.clone(),
                project_id: project_id.to_string(),
                applied_at: now.clone(),
                local_evolution_id: None,
            };

            match self.store.insert_library_adoption(&adoption).await {
                Ok(()) => {
                    adopted_count += 1;
                    tracing::info!(
                        entry_id = %entry.id,
                        project_id = %project_id,
                        kind = %entry.kind,
                        "adopted library entry"
                    );

                    // Update adoption count on the entry
                    let adoption_count = self
                        .store
                        .count_adoptions_for_entry(&entry.id)
                        .await
                        .unwrap_or(0);
                    if let Err(e) = self
                        .store
                        .update_library_entry_scores(
                            &entry.id,
                            entry.evidence_score,
                            adoption_count,
                        )
                        .await
                    {
                        tracing::warn!(error = %e, entry_id = %entry.id, "failed to update adoption count");
                    }
                }
                Err(e) => {
                    tracing::warn!(error = %e, entry_id = %entry.id, "failed to record adoption");
                }
            }
        }

        // Distill principles from clusters of promoted entries
        let principles_created = self.distill_principles().await.unwrap_or_else(|e| {
            tracing::warn!(error = %e, "distill_principles failed");
            0
        });

        Ok((adopted_count, principles_created))
    }

    /// Apply entry content to a target path.
    fn apply_entry_to_path(&self, path: &std::path::Path, content: &str) -> anyhow::Result<()> {
        if let Some(parent) = path.parent() {
            std::fs::create_dir_all(parent)?;
        }
        std::fs::write(path, content)?;
        Ok(())
    }

    /// Distill principles from clusters of promoted entries.
    async fn distill_principles(&self) -> anyhow::Result<u32> {
        let threshold = self.config.principle_distill_threshold as usize;

        // Load all promoted entries
        let promoted = self
            .store
            .list_library_entries_by_status("promoted", 1000)
            .await?;

        if promoted.len() < threshold {
            tracing::debug!(
                count = promoted.len(),
                threshold = threshold,
                "not enough promoted entries to distill principles"
            );
            return Ok(0);
        }

        // Group by kind for clustering
        let mut kind_groups: HashMap<String, Vec<&LibraryEntryRow>> = HashMap::new();
        for entry in &promoted {
            kind_groups
                .entry(entry.kind.clone())
                .or_default()
                .push(entry);
        }

        let mut principles_created = 0u32;

        for (kind, entries) in &kind_groups {
            if entries.len() < threshold {
                continue;
            }

            // Load existing principles to avoid duplicates
            let existing_principles = self.store.list_active_principles().await?;

            // Distill a principle from this cluster
            match self
                .distill_one_principle(kind, entries, &existing_principles)
                .await
            {
                Ok(Some(principle)) => {
                    if let Err(e) = self.store.insert_library_principle(&principle).await {
                        tracing::warn!(error = %e, kind = %kind, "failed to insert principle");
                    } else {
                        principles_created += 1;
                        tracing::info!(
                            principle_id = %principle.id,
                            kind = %kind,
                            title = %principle.title,
                            "distilled new principle"
                        );
                    }
                }
                Ok(None) => {
                    tracing::debug!(kind = %kind, "LLM determined no new principle needed");
                }
                Err(e) => {
                    tracing::warn!(error = %e, kind = %kind, "failed to distill principle");
                }
            }
        }

        Ok(principles_created)
    }

    /// Ask the LLM to distill a single principle from a cluster of entries.
    /// Returns None if the LLM determines no new principle is needed.
    async fn distill_one_principle(
        &self,
        kind: &str,
        entries: &[&LibraryEntryRow],
        existing_principles: &[LibraryPrincipleRow],
    ) -> anyhow::Result<Option<LibraryPrincipleRow>> {
        let entries_summary: String = entries
            .iter()
            .take(20) // Limit to avoid overly long prompts
            .map(|e| format!("- target: {}, evidence: {:.2}", e.target, e.evidence_score))
            .collect::<Vec<_>>()
            .join("\n");

        let existing_titles: String = existing_principles
            .iter()
            .map(|p| format!("- {}", p.title))
            .collect::<Vec<_>>()
            .join("\n");

        let source_ids: Vec<String> = entries.iter().map(|e| e.id.clone()).collect();
        let source_ids_json =
            serde_json::to_string(&source_ids).unwrap_or_else(|_| "[]".to_string());

        let prompt = format!(
            "You are distilling a cross-project software engineering principle from a cluster of library entries.\n\n\
             Kind: {kind}\n\
             Entries ({count} total):\n{entries_summary}\n\n\
             Existing principles (avoid duplicates):\n{existing}\n\n\
             If these entries reveal a generalizable principle not already captured, \
             respond with JSON:\n\
             {{\"title\": \"...\", \"body\": \"...\", \"confidence\": <0.0-1.0>}}\n\n\
             If no new principle is needed (already covered or insufficient signal), \
             respond with: {{\"skip\": true}}",
            kind = kind,
            count = entries.len(),
            entries_summary = entries_summary,
            existing = if existing_titles.is_empty() { "(none)".to_string() } else { existing_titles },
        );

        let messages = vec![
            ChatMessage::new(Role::System, PRINCIPLE_DISTILL_SYSTEM_PROMPT),
            ChatMessage::new(Role::User, prompt),
        ];

        let task_id_str = "library-curate";
        let mut full_response = String::new();
        let model_name = self.gateway.model_for_agent(&self.id()).await;

        match self
            .gateway
            .chat(&self.id(), task_id_str, &messages, &[])
            .await
        {
            Ok(stream) => {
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
                                .record_usage_for_agent(
                                    task_id_str,
                                    "library_curator",
                                    &model_name,
                                    input_tokens,
                                    output_tokens,
                                )
                                .await;
                        }
                        ChatEvent::Error(e) => {
                            tracing::error!(error = %e, "LLM error in principle distillation")
                        }
                        _ => {}
                    }
                }
            }
            Err(e) => return Err(e),
        }

        parse_principle_response(&full_response, &source_ids_json)
    }
}

// -------------------------------------------------------------------------
// Conflict resolution types
// -------------------------------------------------------------------------

enum ConflictResolution {
    /// Entries should be merged into one unified entry.
    Merge {
        merged_content: String,
        merged_tags: String,
    },
    /// Entries should coexist; update context tags to distinguish them.
    Coexist { tags_per_entry: Vec<String> },
}

fn parse_conflict_resolution(text: &str, entry_count: usize) -> anyhow::Result<ConflictResolution> {
    let trimmed = text.trim();
    let parsed: serde_json::Value = if let Ok(v) = serde_json::from_str(trimmed) {
        v
    } else if let (Some(start), Some(end)) = (trimmed.find('{'), trimmed.rfind('}')) {
        serde_json::from_str(&trimmed[start..=end])?
    } else {
        anyhow::bail!("no JSON object in conflict resolution response");
    };

    let action = parsed
        .get("action")
        .and_then(|v| v.as_str())
        .unwrap_or("coexist");

    match action {
        "merge" => {
            let merged_content = parsed
                .get("merged_diff")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .to_string();
            let merged_tags = parsed
                .get("context_tags")
                .map(|v| v.to_string())
                .unwrap_or_else(|| "{}".to_string());
            Ok(ConflictResolution::Merge {
                merged_content,
                merged_tags,
            })
        }
        _ => {
            // coexist: extract per-entry tags array
            let tags_array = parsed
                .get("tags")
                .and_then(|v| v.as_array())
                .cloned()
                .unwrap_or_default();

            let mut tags_per_entry: Vec<String> =
                tags_array.into_iter().map(|v| v.to_string()).collect();

            // Pad with empty objects if the LLM didn't return enough
            while tags_per_entry.len() < entry_count {
                tags_per_entry.push("{}".to_string());
            }

            Ok(ConflictResolution::Coexist { tags_per_entry })
        }
    }
}

fn parse_principle_response(
    text: &str,
    source_ids_json: &str,
) -> anyhow::Result<Option<LibraryPrincipleRow>> {
    let trimmed = text.trim();
    let parsed: serde_json::Value = if let Ok(v) = serde_json::from_str(trimmed) {
        v
    } else if let (Some(start), Some(end)) = (trimmed.find('{'), trimmed.rfind('}')) {
        serde_json::from_str(&trimmed[start..=end])?
    } else {
        return Ok(None);
    };

    // If skip, return None
    if parsed
        .get("skip")
        .and_then(|v| v.as_bool())
        .unwrap_or(false)
    {
        return Ok(None);
    }

    let title = parsed
        .get("title")
        .and_then(|v| v.as_str())
        .unwrap_or("Untitled Principle")
        .to_string();

    let body = parsed
        .get("body")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string();

    let confidence = parsed
        .get("confidence")
        .and_then(|v| v.as_f64())
        .unwrap_or(0.5)
        .clamp(0.0, 1.0);

    let now = Utc::now().to_rfc3339();

    Ok(Some(LibraryPrincipleRow {
        id: Ulid::new().to_string(),
        title,
        body,
        source_entry_ids: source_ids_json.to_string(),
        confidence,
        status: "active".to_string(),
        created_at: now.clone(),
        updated_at: now,
    }))
}

// -------------------------------------------------------------------------
// Prompts
// -------------------------------------------------------------------------

const GENERALIZABILITY_SYSTEM_PROMPT: &str = "\
You are an expert at evaluating software evolution patterns for cross-project applicability. \
Given an evolution (change) applied to a project, score how generalizable it is (0.0 = project-specific, 1.0 = universal). \
Output ONLY valid JSON: {\"score\": <float>, \"reasoning\": \"<string>\", \
\"context_tags\": {\"languages\": [...], \"frameworks\": [...], \"project_types\": [...]}}";

const CONFLICT_RESOLUTION_SYSTEM_PROMPT: &str = "\
You are an expert at resolving conflicts between software library entries. \
Given two or more conflicting entries for the same kind and target, determine whether \
they should be merged into a single entry or allowed to coexist with distinct context tags. \
Output ONLY valid JSON as instructed.";

const PRINCIPLE_DISTILL_SYSTEM_PROMPT: &str = "\
You are an expert at distilling software engineering principles from patterns observed across projects. \
Given a cluster of library entries of the same kind, identify if there is a generalizable principle \
that should be recorded. Output ONLY valid JSON as instructed.";

// -------------------------------------------------------------------------
// Parsers
// -------------------------------------------------------------------------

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

    fn mock_gateway() -> Arc<LlmGateway> {
        let json_response = r#"{"score": 0.8, "reasoning": "Generally applicable", "context_tags": {"languages": ["rust"], "frameworks": [], "project_types": ["backend"]}}"#;
        let mut gw = LlmGateway::new("mock".into(), None);
        let mock =
            Arc::new(MockProvider::new(vec![MockResponse::text(json_response)]).with_cycling(true));
        gw.add_provider("mock", mock);
        Arc::new(gw)
    }

    fn test_store() -> SharedStore {
        make_shared_store()
    }

    fn make_shared_store() -> SharedStore {
        swx_store::StoreProxy::new_in_memory().expect("in-memory store")
    }

    fn make_evolution(
        id: &str,
        project_id: Option<&str>,
        pre_score: f64,
        post_score: Option<f64>,
    ) -> EvolutionRow {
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
        let config = LibraryConfig {
            min_evidence_score: 0.05,
            min_generalizability: 0.5,
            ..LibraryConfig::default()
        };

        // Insert an evolution that should be promoted (evidence = post - pre = 0.9 - 0.6 = 0.3)
        let evo = make_evolution("evo-test-1", Some("proj-alpha"), 0.6, Some(0.9));
        store.insert_evolution(&evo).await.unwrap();

        let curator =
            LibraryCurator::new(gw, store.clone(), tmp.path().to_path_buf(), config).unwrap();
        let count = curator.phase_promote().await.unwrap();

        assert_eq!(count, 1, "one evolution should be promoted");

        // Verify the entry was inserted into the store
        let entries = store
            .list_library_entries_by_status("candidate", 10)
            .await
            .unwrap();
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

    #[tokio::test]
    async fn test_phase_resolve_no_conflicts() {
        // No promoted entries → no conflicts
        let store = test_store();
        let gateway = mock_gateway();
        let tmp = tempfile::tempdir().unwrap();
        let curator = LibraryCurator::new(
            gateway,
            store,
            tmp.path().to_path_buf(),
            LibraryConfig::default(),
        )
        .unwrap();
        let count = curator.phase_resolve_conflicts().await.unwrap();
        assert_eq!(count, 0);
    }

    #[tokio::test]
    async fn test_phase_adopt_empty_library() {
        let store = test_store();
        let gateway = mock_gateway();
        let tmp = tempfile::tempdir().unwrap();
        let curator = LibraryCurator::new(
            gateway,
            store,
            tmp.path().to_path_buf(),
            LibraryConfig::default(),
        )
        .unwrap();
        let (adopted, principles) = curator.phase_adopt_and_distill("proj-1").await.unwrap();
        assert_eq!(adopted, 0);
        assert_eq!(principles, 0);
    }
}
