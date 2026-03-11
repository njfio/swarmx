use std::collections::HashMap;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

use crate::MemoryError;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SkillMeta {
    pub id: String,
    pub name: String,
    pub description: String,
    pub owner: String,
    pub trigger: Option<String>,
    pub version: u32,
    pub path: PathBuf,
    pub scripts: Vec<PathBuf>,
    pub references: Vec<PathBuf>,
    pub success_rate: Option<f32>,
    pub invocation_count: u32,
}

pub struct SkillRegistry {
    skills: HashMap<String, SkillMeta>,
}

impl SkillRegistry {
    pub fn load(_global_path: &Path, _project_path: Option<&Path>) -> Result<Self, MemoryError> {
        Ok(Self { skills: HashMap::new() })
    }

    pub fn all(&self) -> Vec<&SkillMeta> {
        self.skills.values().collect()
    }

    pub fn get(&self, id: &str) -> Option<&SkillMeta> {
        self.skills.get(id)
    }

    pub fn for_agent(&self, agent_id: &str) -> Vec<&SkillMeta> {
        self.skills.values().filter(|s| s.owner == agent_id).collect()
    }

    pub fn load_body(&self, _id: &str) -> Result<String, MemoryError> {
        todo!()
    }

    pub fn record_invocation(&mut self, _id: &str, _success: bool) {
    }

    pub fn count(&self) -> usize {
        self.skills.len()
    }
}
