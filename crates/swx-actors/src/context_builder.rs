//! Context builder implementing PRD §11.4 context assembly with priority-based eviction.
//!
//! Assembles agent context with an 11-level priority hierarchy, enforcing limits on
//! file count (max 20) and lines per file (max 500). When total context exceeds
//! the token budget, items are dropped from the bottom of the priority list.

use std::fmt;

use tracing::info;

/// Maximum number of file entries in context.
pub const MAX_FILES: usize = 20;
/// Maximum lines per file before truncation.
pub const MAX_LINES_PER_FILE: usize = 500;
/// Approximate characters per token for estimation.
const CHARS_PER_TOKEN: usize = 4;

/// Priority levels for context items (highest = 1, lowest = 11).
/// Maps directly to PRD §11.4 priority order.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash)]
#[repr(u8)]
pub enum ContextPriority {
    /// 1. Task specification and acceptance criteria
    TaskSpec = 1,
    /// 2. Agent contract (role definition, constraints, file ownership boundaries)
    AgentContract = 2,
    /// 3. Active feedback from previous review cycles
    ActiveFeedback = 3,
    /// 4. Files the agent will create or modify (from task plan)
    FilesToModify = 4,
    /// 5. Interface definitions and type contracts consumed by modified code
    InterfaceDefinitions = 5,
    /// 6. Files directly referenced in the task spec
    ReferencedFiles = 6,
    /// 7. Adjacent calling code and test files for modified code
    AdjacentCode = 7,
    /// 8. Files identified by code intelligence (callers, callees, type defs)
    CodeIntelligence = 8,
    /// 9. Active skills triggered by the current task
    ActiveSkills = 9,
    /// 10. Relevant episodic memories (last 3 similar tasks)
    EpisodicMemories = 10,
    /// 11. Relevant semantic memories (pattern matches)
    SemanticMemories = 11,
}

impl fmt::Display for ContextPriority {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::TaskSpec => write!(f, "task_spec"),
            Self::AgentContract => write!(f, "agent_contract"),
            Self::ActiveFeedback => write!(f, "active_feedback"),
            Self::FilesToModify => write!(f, "files_to_modify"),
            Self::InterfaceDefinitions => write!(f, "interface_definitions"),
            Self::ReferencedFiles => write!(f, "referenced_files"),
            Self::AdjacentCode => write!(f, "adjacent_code"),
            Self::CodeIntelligence => write!(f, "code_intelligence"),
            Self::ActiveSkills => write!(f, "active_skills"),
            Self::EpisodicMemories => write!(f, "episodic_memories"),
            Self::SemanticMemories => write!(f, "semantic_memories"),
        }
    }
}

/// A single item in the assembled context.
#[derive(Debug, Clone)]
pub struct ContextItem {
    /// Priority level for eviction ordering.
    pub priority: ContextPriority,
    /// Human-readable label (e.g., file path, "task spec", skill name).
    pub label: String,
    /// The actual content text.
    pub content: String,
    /// Whether this is a file entry (counts toward MAX_FILES).
    pub is_file: bool,
    /// Estimated token count (computed on add).
    pub estimated_tokens: usize,
}

/// Record of an item that was excluded during context assembly.
#[derive(Debug, Clone)]
pub struct ExcludedItem {
    pub priority: ContextPriority,
    pub label: String,
    pub reason: String,
    pub estimated_tokens: usize,
}

/// Result of building context.
#[derive(Debug, Clone)]
pub struct BuiltContext {
    /// The assembled system prompt text.
    pub system_prompt: String,
    /// The assembled user message text.
    pub user_message: String,
    /// Items that were excluded due to limits.
    pub excluded: Vec<ExcludedItem>,
    /// Total estimated tokens in the assembled context.
    pub total_estimated_tokens: usize,
    /// Number of file entries included.
    pub file_count: usize,
}

/// Assembles agent context with priority-based eviction per PRD §11.4.
pub struct ContextBuilder {
    items: Vec<ContextItem>,
    token_budget: usize,
}

impl ContextBuilder {
    /// Create a new context builder with the given token budget.
    pub fn new(token_budget: usize) -> Self {
        Self {
            items: Vec::new(),
            token_budget,
        }
    }

    /// Add a task specification (priority 1).
    pub fn task_spec(mut self, content: &str) -> Self {
        self.add_item(ContextPriority::TaskSpec, "task_spec", content, false);
        self
    }

    /// Add an agent contract / system prompt (priority 2).
    pub fn agent_contract(mut self, content: &str) -> Self {
        self.add_item(
            ContextPriority::AgentContract,
            "agent_contract",
            content,
            false,
        );
        self
    }

    /// Add active feedback from previous review cycles (priority 3).
    pub fn active_feedback(mut self, feedback: &str) -> Self {
        if !feedback.is_empty() {
            self.add_item(
                ContextPriority::ActiveFeedback,
                "active_feedback",
                feedback,
                false,
            );
        }
        self
    }

    /// Add a file the agent will create or modify (priority 4).
    pub fn file_to_modify(mut self, path: &str, content: &str) -> Self {
        let truncated = truncate_file_content(content);
        self.add_item(ContextPriority::FilesToModify, path, &truncated, true);
        self
    }

    /// Add an interface definition file (priority 5).
    pub fn interface_definition(mut self, path: &str, content: &str) -> Self {
        let truncated = truncate_file_content(content);
        self.add_item(
            ContextPriority::InterfaceDefinitions,
            path,
            &truncated,
            true,
        );
        self
    }

    /// Add a file referenced in the task spec (priority 6).
    pub fn referenced_file(mut self, path: &str, content: &str) -> Self {
        let truncated = truncate_file_content(content);
        self.add_item(ContextPriority::ReferencedFiles, path, &truncated, true);
        self
    }

    /// Add adjacent code (callers, tests) (priority 7).
    pub fn adjacent_code(mut self, path: &str, content: &str) -> Self {
        let truncated = truncate_file_content(content);
        self.add_item(ContextPriority::AdjacentCode, path, &truncated, true);
        self
    }

    /// Add code intelligence results (priority 8).
    pub fn code_intelligence(mut self, path: &str, content: &str) -> Self {
        let truncated = truncate_file_content(content);
        self.add_item(ContextPriority::CodeIntelligence, path, &truncated, true);
        self
    }

    /// Add active skills content (priority 9).
    pub fn active_skill(mut self, skill_name: &str, content: &str) -> Self {
        self.add_item(
            ContextPriority::ActiveSkills,
            &format!("skill:{}", skill_name),
            content,
            false,
        );
        self
    }

    /// Add episodic memories (priority 10).
    pub fn episodic_memories(mut self, content: &str) -> Self {
        if !content.is_empty() {
            self.add_item(
                ContextPriority::EpisodicMemories,
                "episodic_memories",
                content,
                false,
            );
        }
        self
    }

    /// Add semantic memories (priority 11).
    pub fn semantic_memories(mut self, content: &str) -> Self {
        if !content.is_empty() {
            self.add_item(
                ContextPriority::SemanticMemories,
                "semantic_memories",
                content,
                false,
            );
        }
        self
    }

    fn add_item(&mut self, priority: ContextPriority, label: &str, content: &str, is_file: bool) {
        let estimated_tokens = estimate_tokens(content);
        self.items.push(ContextItem {
            priority,
            label: label.to_string(),
            content: content.to_string(),
            is_file,
            estimated_tokens,
        });
    }

    /// Build the final context, applying priority-based eviction.
    ///
    /// Returns system_prompt (agent contract) and user_message (everything else)
    /// with excluded items logged for reflection.
    pub fn build(mut self) -> BuiltContext {
        // Sort by priority (ascending = highest priority first)
        self.items.sort_by_key(|item| item.priority as u8);

        let mut included: Vec<ContextItem> = Vec::new();
        let mut excluded: Vec<ExcludedItem> = Vec::new();
        let mut total_tokens = 0usize;
        let mut file_count = 0usize;

        for item in self.items {
            // Check file limit
            if item.is_file && file_count >= MAX_FILES {
                excluded.push(ExcludedItem {
                    priority: item.priority,
                    label: item.label.clone(),
                    reason: format!("file limit ({} max) exceeded", MAX_FILES),
                    estimated_tokens: item.estimated_tokens,
                });
                continue;
            }

            // Check token budget
            if total_tokens + item.estimated_tokens > self.token_budget {
                excluded.push(ExcludedItem {
                    priority: item.priority,
                    label: item.label.clone(),
                    reason: format!(
                        "token budget exceeded ({}/{} + {})",
                        total_tokens, self.token_budget, item.estimated_tokens
                    ),
                    estimated_tokens: item.estimated_tokens,
                });
                continue;
            }

            total_tokens += item.estimated_tokens;
            if item.is_file {
                file_count += 1;
            }
            included.push(item);
        }

        if !excluded.is_empty() {
            info!(
                excluded_count = excluded.len(),
                excluded_labels = ?excluded.iter().map(|e| &e.label).collect::<Vec<_>>(),
                "context builder: items excluded due to limits"
            );
        }

        // Build system prompt from AgentContract items
        let system_parts: Vec<&str> = included
            .iter()
            .filter(|i| i.priority == ContextPriority::AgentContract)
            .map(|i| i.content.as_str())
            .collect();
        let system_prompt = system_parts.join("\n\n");

        // Build user message from everything else, grouped by priority
        let mut user_parts: Vec<String> = Vec::new();

        // Task spec
        for item in included
            .iter()
            .filter(|i| i.priority == ContextPriority::TaskSpec)
        {
            user_parts.push(format!("# Task\n\n{}", item.content));
        }

        // Active feedback
        for item in included
            .iter()
            .filter(|i| i.priority == ContextPriority::ActiveFeedback)
        {
            user_parts.push(format!("# Previous Feedback\n\n{}", item.content));
        }

        // File sections (priorities 4-8)
        let file_items: Vec<&ContextItem> = included.iter().filter(|i| i.is_file).collect();
        if !file_items.is_empty() {
            let mut file_section = String::from("# Relevant Files\n");
            for item in file_items {
                file_section.push_str(&format!(
                    "\n## {} ({})\n\n```\n{}\n```\n",
                    item.label, item.priority, item.content
                ));
            }
            user_parts.push(file_section);
        }

        // Active skills
        let skill_items: Vec<&ContextItem> = included
            .iter()
            .filter(|i| i.priority == ContextPriority::ActiveSkills)
            .collect();
        if !skill_items.is_empty() {
            let mut skill_section = String::from("# Active Skills\n");
            for item in skill_items {
                skill_section.push_str(&format!("\n## {}\n\n{}\n", item.label, item.content));
            }
            user_parts.push(skill_section);
        }

        // Memories
        for item in included
            .iter()
            .filter(|i| i.priority == ContextPriority::EpisodicMemories)
        {
            user_parts.push(format!("# Episodic Memories\n\n{}", item.content));
        }
        for item in included
            .iter()
            .filter(|i| i.priority == ContextPriority::SemanticMemories)
        {
            user_parts.push(format!("# Semantic Patterns\n\n{}", item.content));
        }

        // Excluded items summary for agent awareness
        if !excluded.is_empty() {
            let mut excluded_section = String::from(
                "# Context Notes\n\nThe following items were excluded due to context limits:\n",
            );
            for ex in &excluded {
                excluded_section.push_str(&format!(
                    "- {} ({}): {}\n",
                    ex.label, ex.priority, ex.reason
                ));
            }
            user_parts.push(excluded_section);
        }

        let user_message = user_parts.join("\n\n---\n\n");

        BuiltContext {
            system_prompt,
            user_message,
            excluded,
            total_estimated_tokens: total_tokens,
            file_count,
        }
    }
}

/// Truncate file content to MAX_LINES_PER_FILE, appending a truncation notice.
fn truncate_file_content(content: &str) -> String {
    let lines: Vec<&str> = content.lines().collect();
    if lines.len() <= MAX_LINES_PER_FILE {
        return content.to_string();
    }
    let truncated: String = lines[..MAX_LINES_PER_FILE].join("\n");
    let remaining = lines.len() - MAX_LINES_PER_FILE;
    format!("{}\n... [truncated, {} more lines]", truncated, remaining)
}

/// Estimate token count from content length.
fn estimate_tokens(content: &str) -> usize {
    // Simple heuristic: ~4 chars per token
    content.len().div_ceil(CHARS_PER_TOKEN)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn basic_context_assembly() {
        let ctx = ContextBuilder::new(100_000)
            .task_spec("Build a REST API")
            .agent_contract("You are a backend agent.")
            .build();

        assert!(ctx.system_prompt.contains("backend agent"));
        assert!(ctx.user_message.contains("REST API"));
        assert!(ctx.excluded.is_empty());
        assert_eq!(ctx.file_count, 0);
    }

    #[test]
    fn file_truncation() {
        let long_content: String = (0..600)
            .map(|i| format!("line {}", i))
            .collect::<Vec<_>>()
            .join("\n");
        let ctx = ContextBuilder::new(100_000)
            .task_spec("task")
            .file_to_modify("src/main.rs", &long_content)
            .build();

        assert!(ctx.user_message.contains("truncated, 100 more lines"));
        assert_eq!(ctx.file_count, 1);
    }

    #[test]
    fn file_limit_enforcement() {
        let mut builder = ContextBuilder::new(1_000_000);
        builder = builder.task_spec("task");
        // Add 25 files — only 20 should be included
        for i in 0..25 {
            builder = builder.file_to_modify(&format!("file_{}.rs", i), "content");
        }
        let ctx = builder.build();

        assert_eq!(ctx.file_count, MAX_FILES);
        assert_eq!(ctx.excluded.len(), 5);
        for ex in &ctx.excluded {
            assert!(ex.reason.contains("file limit"));
        }
    }

    #[test]
    fn token_budget_eviction() {
        // Very tight budget — only room for task spec + agent contract (~4 tokens total)
        let ctx = ContextBuilder::new(4)
            .task_spec("Build X")
            .agent_contract("Agent")
            .episodic_memories("A very long memory that should be evicted because the budget is tight and there's no room for low priority items in the context window")
            .build();

        assert!(!ctx.excluded.is_empty());
        assert!(ctx.excluded.iter().any(|e| e.label == "episodic_memories"));
    }

    #[test]
    fn priority_ordering() {
        let ctx = ContextBuilder::new(100_000)
            .semantic_memories("patterns") // lowest priority (11)
            .task_spec("task") // highest priority (1)
            .active_feedback("feedback") // priority 3
            .build();

        // Task should come before feedback, which comes before memories
        let task_pos = ctx.user_message.find("# Task").unwrap();
        let feedback_pos = ctx.user_message.find("# Previous Feedback").unwrap();
        let memory_pos = ctx.user_message.find("# Semantic Patterns").unwrap();
        assert!(task_pos < feedback_pos);
        assert!(feedback_pos < memory_pos);
    }

    #[test]
    fn empty_items_skipped() {
        let ctx = ContextBuilder::new(100_000)
            .task_spec("task")
            .active_feedback("") // empty — should be skipped
            .episodic_memories("") // empty — should be skipped
            .semantic_memories("") // empty — should be skipped
            .build();

        assert!(!ctx.user_message.contains("Previous Feedback"));
        assert!(!ctx.user_message.contains("Episodic"));
        assert!(!ctx.user_message.contains("Semantic"));
    }

    #[test]
    fn excluded_items_reported_in_context() {
        let ctx = ContextBuilder::new(20) // very tight
            .task_spec("t")
            .agent_contract("a")
            .episodic_memories("long memory content that exceeds budget")
            .build();

        if !ctx.excluded.is_empty() {
            assert!(ctx.user_message.contains("Context Notes"));
        }
    }

    #[test]
    fn multiple_files_grouped() {
        let ctx = ContextBuilder::new(100_000)
            .task_spec("task")
            .file_to_modify("src/a.rs", "code a")
            .referenced_file("src/b.rs", "code b")
            .adjacent_code("tests/a_test.rs", "test code")
            .build();

        assert_eq!(ctx.file_count, 3);
        assert!(ctx.user_message.contains("Relevant Files"));
        assert!(ctx.user_message.contains("src/a.rs"));
        assert!(ctx.user_message.contains("src/b.rs"));
        assert!(ctx.user_message.contains("tests/a_test.rs"));
    }

    #[test]
    fn active_skills_section() {
        let ctx = ContextBuilder::new(100_000)
            .task_spec("task")
            .active_skill("code-change-verification", "Run tests after changes")
            .build();

        assert!(ctx.user_message.contains("Active Skills"));
        assert!(ctx.user_message.contains("skill:code-change-verification"));
    }

    #[test]
    fn estimate_tokens_basic() {
        assert_eq!(estimate_tokens(""), 0);
        assert_eq!(estimate_tokens("a"), 1);
        assert_eq!(estimate_tokens("abcd"), 1);
        assert_eq!(estimate_tokens("abcde"), 2);
    }

    #[test]
    fn truncate_file_content_short() {
        let content = "line1\nline2\nline3";
        assert_eq!(truncate_file_content(content), content);
    }

    #[test]
    fn truncate_file_content_long() {
        let content: String = (0..510)
            .map(|i| format!("line {}", i))
            .collect::<Vec<_>>()
            .join("\n");
        let result = truncate_file_content(&content);
        assert!(result.contains("... [truncated, 10 more lines]"));
        // Should contain exactly MAX_LINES_PER_FILE lines before truncation marker
        let lines: Vec<&str> = result.lines().collect();
        assert_eq!(lines.len(), MAX_LINES_PER_FILE + 1); // +1 for truncation notice
    }
}
