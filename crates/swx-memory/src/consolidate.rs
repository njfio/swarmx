use std::sync::Arc;

use swx_index::embed::EmbeddingProvider;
use tracing::debug;

use crate::semantic::SemanticPattern;
use crate::{EpisodicMemory, MemoryError};

const SIMILARITY_THRESHOLD: f32 = 0.85;

pub struct Consolidator {
    embedder: Arc<dyn EmbeddingProvider>,
}

impl Consolidator {
    pub fn new(embedder: Arc<dyn EmbeddingProvider>) -> Self {
        Self { embedder }
    }

    pub fn embedder(&self) -> &Arc<dyn EmbeddingProvider> {
        &self.embedder
    }

    /// Consolidate episodic memories into semantic patterns.
    ///
    /// Algorithm:
    /// 1. Filter episodes with a generalizable_lesson
    /// 2. Embed each lesson text
    /// 3. Group by cosine similarity (threshold 0.85, greedy single-linkage)
    /// 4. For each group with 2+ episodes: create a SemanticPattern
    pub async fn consolidate(
        &self,
        episodes: &[EpisodicMemory],
    ) -> Result<Vec<SemanticPattern>, MemoryError> {
        // Step 1: Filter episodes with lessons.
        let with_lessons: Vec<&EpisodicMemory> = episodes
            .iter()
            .filter(|e| e.generalizable_lesson.is_some())
            .collect();

        if with_lessons.is_empty() {
            return Ok(Vec::new());
        }

        // Step 2: Embed lesson texts.
        let texts: Vec<String> = with_lessons
            .iter()
            .map(|e| e.generalizable_lesson.clone().unwrap())
            .collect();
        let embeddings = self.embedder.embed(&texts).await?;

        // Step 3: Greedy single-linkage clustering.
        let groups = cluster_by_similarity(&embeddings, SIMILARITY_THRESHOLD);

        // Step 4: Synthesize patterns from groups with 2+ members.
        let now = chrono::Utc::now().to_rfc3339();
        let mut patterns = Vec::new();

        for group in groups {
            if group.len() < 2 {
                continue;
            }

            let group_episodes: Vec<&EpisodicMemory> =
                group.iter().map(|&i| with_lessons[i]).collect();

            let group_embeddings: Vec<&Vec<f32>> = group.iter().map(|&i| &embeddings[i]).collect();

            // Pattern name: first lesson truncated to 80 chars.
            let first_lesson = group_episodes[0].generalizable_lesson.as_deref().unwrap();
            let pattern_name = if first_lesson.len() > 80 {
                format!("{}...", &first_lesson[..77])
            } else {
                first_lesson.to_string()
            };

            // Description: unique lessons joined.
            let mut unique_lessons: Vec<&str> = group_episodes
                .iter()
                .filter_map(|e| e.generalizable_lesson.as_deref())
                .collect();
            unique_lessons.sort();
            unique_lessons.dedup();
            let description = unique_lessons.join("; ");

            // Rule: most common lesson (first in sorted frequency).
            let rule = first_lesson.to_string();

            // Confidence: min(1.0, count / 5.0)
            let observation_count = group.len() as u32;
            let confidence = (observation_count as f32 / 5.0).min(1.0);

            // Source episodes.
            let source_episodes: Vec<String> =
                group_episodes.iter().map(|e| e.id.clone()).collect();

            // Projects.
            let mut projects: Vec<String> = group_episodes
                .iter()
                .map(|e| e.project_id.clone())
                .collect();
            projects.sort();
            projects.dedup();

            // Mean vector (normalized).
            let vector = mean_vector(&group_embeddings);

            patterns.push(SemanticPattern {
                id: ulid::Ulid::new().to_string(),
                pattern_name,
                description,
                rule,
                confidence,
                observation_count,
                source_episodes,
                projects,
                vector,
                created_at: now.clone(),
                last_confirmed: now.clone(),
            });
        }

        debug!(
            "consolidated {} episodes into {} patterns",
            with_lessons.len(),
            patterns.len()
        );
        Ok(patterns)
    }
}

/// Greedy single-linkage clustering by cosine similarity.
/// Returns groups as vectors of indices into the input.
fn cluster_by_similarity(embeddings: &[Vec<f32>], threshold: f32) -> Vec<Vec<usize>> {
    let n = embeddings.len();
    let mut groups: Vec<Vec<usize>> = Vec::new();
    let mut assigned = vec![false; n];

    for i in 0..n {
        if assigned[i] {
            continue;
        }

        let mut group = vec![i];
        assigned[i] = true;

        // Single-linkage means a chain of similarities keeps nodes in the
        // same component, even if the endpoints are not directly similar.
        let mut frontier = vec![i];
        while let Some(current) = frontier.pop() {
            for j in 0..n {
                if assigned[j] {
                    continue;
                }
                let sim = cosine_similarity(&embeddings[current], &embeddings[j]);
                if sim >= threshold {
                    group.push(j);
                    assigned[j] = true;
                    frontier.push(j);
                }
            }
        }

        groups.push(group);
    }

    groups
}

fn cosine_similarity(a: &[f32], b: &[f32]) -> f32 {
    let dot: f32 = a.iter().zip(b.iter()).map(|(x, y)| x * y).sum();
    let norm_a: f32 = a.iter().map(|x| x * x).sum::<f32>().sqrt();
    let norm_b: f32 = b.iter().map(|x| x * x).sum::<f32>().sqrt();
    if norm_a == 0.0 || norm_b == 0.0 {
        return 0.0;
    }
    dot / (norm_a * norm_b)
}

fn mean_vector(vectors: &[&Vec<f32>]) -> Vec<f32> {
    if vectors.is_empty() {
        return Vec::new();
    }
    let dim = vectors[0].len();
    let mut mean = vec![0.0f32; dim];
    for v in vectors {
        for (i, val) in v.iter().enumerate() {
            mean[i] += val;
        }
    }
    // Normalize to unit length.
    let norm: f32 = mean.iter().map(|x| x * x).sum::<f32>().sqrt();
    if norm > 0.0 {
        for x in &mut mean {
            *x /= norm;
        }
    }
    mean
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::Outcome;

    fn make_episode(id: &str, lesson: &str) -> EpisodicMemory {
        EpisodicMemory {
            id: id.to_string(),
            task_id: "task-1".to_string(),
            agent_id: "backend".to_string(),
            project_id: "proj-1".to_string(),
            outcome: Outcome::Pass,
            what_worked: vec![],
            what_failed: vec![],
            root_cause: None,
            strategy_for_next: None,
            generalizable_lesson: Some(lesson.to_string()),
            tools_used: vec![],
            skills_invoked: vec![],
            tokens_used: 0,
            duration_ms: 0,
            consolidated: false,
            created_at: chrono::Utc::now(),
        }
    }

    #[test]
    fn test_cosine_similarity_identical() {
        let a = vec![1.0, 0.0, 0.0];
        let b = vec![1.0, 0.0, 0.0];
        let sim = cosine_similarity(&a, &b);
        assert!((sim - 1.0).abs() < 0.001);
    }

    #[test]
    fn test_cosine_similarity_orthogonal() {
        let a = vec![1.0, 0.0, 0.0];
        let b = vec![0.0, 1.0, 0.0];
        let sim = cosine_similarity(&a, &b);
        assert!(sim.abs() < 0.001);
    }

    #[test]
    fn test_cluster_identical_vectors() {
        let embeddings = vec![
            vec![1.0, 0.0, 0.0],
            vec![1.0, 0.0, 0.0],
            vec![1.0, 0.0, 0.0],
        ];
        let groups = cluster_by_similarity(&embeddings, 0.85);
        assert_eq!(groups.len(), 1);
        assert_eq!(groups[0].len(), 3);
    }

    #[test]
    fn test_cluster_distinct_vectors() {
        let embeddings = vec![
            vec![1.0, 0.0, 0.0],
            vec![0.0, 1.0, 0.0],
            vec![0.0, 0.0, 1.0],
        ];
        let groups = cluster_by_similarity(&embeddings, 0.85);
        assert_eq!(groups.len(), 3); // each in its own group
    }

    #[test]
    fn test_cluster_transitive_similarity() {
        let embeddings = vec![vec![1.0, 0.0], vec![0.8660254, 0.5], vec![0.5, 0.8660254]];
        let groups = cluster_by_similarity(&embeddings, 0.85);
        assert_eq!(groups.len(), 1);
        assert_eq!(groups[0].len(), 3);
    }

    #[test]
    fn test_mean_vector_normalized() {
        let v1 = vec![1.0, 0.0];
        let v2 = vec![0.0, 1.0];
        let mean = mean_vector(&[&v1, &v2]);
        let norm: f32 = mean.iter().map(|x| x * x).sum::<f32>().sqrt();
        assert!((norm - 1.0).abs() < 0.01);
    }

    #[tokio::test]
    async fn test_consolidate_groups_similar_lessons() {
        // Use MockProvider which gives deterministic vectors from text.
        let mock = Arc::new(swx_index::embed::MockProvider::new(128));
        let consolidator = Consolidator::new(mock);

        // Same lesson text -> same vector -> should cluster.
        let episodes = vec![
            make_episode("ep-1", "always check return types"),
            make_episode("ep-2", "always check return types"),
            make_episode("ep-3", "always check return types"),
        ];

        let patterns = consolidator.consolidate(&episodes).await.unwrap();
        assert_eq!(patterns.len(), 1);
        assert_eq!(patterns[0].observation_count, 3);
        assert_eq!(patterns[0].source_episodes.len(), 3);
        assert!((patterns[0].confidence - 0.6).abs() < 0.01); // 3/5 = 0.6
    }

    #[tokio::test]
    async fn test_consolidate_skips_single_episodes() {
        let mock = Arc::new(swx_index::embed::MockProvider::new(128));
        let consolidator = Consolidator::new(mock);

        // Each has unique text -> unique vector -> no clusters >= 2.
        let episodes = vec![
            make_episode("ep-1", "lesson alpha"),
            make_episode("ep-2", "lesson beta"),
            make_episode("ep-3", "lesson gamma"),
        ];

        let patterns = consolidator.consolidate(&episodes).await.unwrap();
        assert!(
            patterns.is_empty(),
            "single-member groups should be skipped"
        );
    }

    #[tokio::test]
    async fn test_consolidate_empty_input() {
        let mock = Arc::new(swx_index::embed::MockProvider::new(128));
        let consolidator = Consolidator::new(mock);

        let patterns = consolidator.consolidate(&[]).await.unwrap();
        assert!(patterns.is_empty());
    }

    struct TransitiveEmbedder;

    #[async_trait::async_trait]
    impl EmbeddingProvider for TransitiveEmbedder {
        async fn embed(
            &self,
            texts: &[String],
        ) -> Result<Vec<Vec<f32>>, swx_index::embed::EmbedError> {
            Ok(texts
                .iter()
                .map(|text| match text.as_str() {
                    "A" => vec![1.0, 0.0],
                    "B" => vec![0.8660254, 0.5],
                    "C" => vec![0.5, 0.8660254],
                    _ => vec![0.0, 1.0],
                })
                .collect())
        }

        fn dimensions(&self) -> usize {
            2
        }

        fn model_name(&self) -> &str {
            "transitive"
        }
    }

    #[tokio::test]
    async fn test_consolidate_supports_transitive_single_linkage() {
        let consolidator = Consolidator::new(Arc::new(TransitiveEmbedder));
        let episodes = vec![
            make_episode("ep-1", "A"),
            make_episode("ep-2", "B"),
            make_episode("ep-3", "C"),
        ];

        let patterns = consolidator.consolidate(&episodes).await.unwrap();
        assert_eq!(patterns.len(), 1);
        assert_eq!(patterns[0].observation_count, 3);
    }
}
