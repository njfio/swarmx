use serde::{Deserialize, Serialize};
use crate::evolution::EvolutionKind;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum LibraryEntryKind {
    Scaffold,
    SkillEdit,
    Pattern,
}

impl TryFrom<EvolutionKind> for LibraryEntryKind {
    type Error = &'static str;
    fn try_from(kind: EvolutionKind) -> Result<Self, Self::Error> {
        match kind {
            EvolutionKind::PromptEdit => Ok(LibraryEntryKind::Scaffold),
            EvolutionKind::SkillEdit => Ok(LibraryEntryKind::SkillEdit),
            _ => Err("evolution kind not promotable to library"),
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum LibraryEntryStatus {
    Candidate,
    Promoted,
    Retired,
    Rejected,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct ContextTags {
    #[serde(default)]
    pub languages: Vec<String>,
    #[serde(default)]
    pub frameworks: Vec<String>,
    #[serde(default)]
    pub project_types: Vec<String>,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_library_entry_kind_serde() {
        let kind = LibraryEntryKind::Scaffold;
        let json = serde_json::to_string(&kind).unwrap();
        assert_eq!(json, "\"scaffold\"");
        let parsed: LibraryEntryKind = serde_json::from_str(&json).unwrap();
        assert_eq!(kind, parsed);
    }

    #[test]
    fn test_library_entry_status_serde() {
        let status = LibraryEntryStatus::Promoted;
        let json = serde_json::to_string(&status).unwrap();
        let parsed: LibraryEntryStatus = serde_json::from_str(&json).unwrap();
        assert_eq!(status, parsed);
    }

    #[test]
    fn test_context_tags_default() {
        let tags = ContextTags::default();
        assert!(tags.languages.is_empty());
        assert!(tags.frameworks.is_empty());
        assert!(tags.project_types.is_empty());
    }

    #[test]
    fn test_context_tags_serde() {
        let tags = ContextTags {
            languages: vec!["rust".to_string(), "python".to_string()],
            frameworks: vec![],
            project_types: vec!["cli".to_string()],
        };
        let json = serde_json::to_string(&tags).unwrap();
        let parsed: ContextTags = serde_json::from_str(&json).unwrap();
        assert_eq!(tags, parsed);
        assert_eq!(parsed.languages, vec!["rust", "python"]);
        assert_eq!(parsed.project_types, vec!["cli"]);
    }

    #[test]
    fn test_library_entry_kind_from_evolution_kind() {
        assert_eq!(
            LibraryEntryKind::try_from(EvolutionKind::PromptEdit),
            Ok(LibraryEntryKind::Scaffold)
        );
        assert_eq!(
            LibraryEntryKind::try_from(EvolutionKind::SkillEdit),
            Ok(LibraryEntryKind::SkillEdit)
        );
        assert!(LibraryEntryKind::try_from(EvolutionKind::ToolAdd).is_err());
        assert!(LibraryEntryKind::try_from(EvolutionKind::WorkflowChange).is_err());
        assert!(LibraryEntryKind::try_from(EvolutionKind::SpecChange).is_err());
    }
}
