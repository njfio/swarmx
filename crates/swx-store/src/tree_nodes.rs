use crate::db::{Store, StoreResult};
use rusqlite::params;
use std::str::FromStr;

/// Status of a tree node in the solution tree.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum NodeStatus {
    Pending,
    Executing,
    Passed,
    Failed,
    Pruned,
    Winner,
}

impl NodeStatus {
    pub fn as_str(&self) -> &'static str {
        match self {
            NodeStatus::Pending => "pending",
            NodeStatus::Executing => "executing",
            NodeStatus::Passed => "passed",
            NodeStatus::Failed => "failed",
            NodeStatus::Pruned => "pruned",
            NodeStatus::Winner => "winner",
        }
    }

    pub fn parse(s: &str) -> Option<NodeStatus> {
        match s {
            "pending" => Some(NodeStatus::Pending),
            "executing" => Some(NodeStatus::Executing),
            "passed" => Some(NodeStatus::Passed),
            "failed" => Some(NodeStatus::Failed),
            "pruned" => Some(NodeStatus::Pruned),
            "winner" => Some(NodeStatus::Winner),
            _ => None,
        }
    }
}

impl FromStr for NodeStatus {
    type Err = &'static str;

    fn from_str(s: &str) -> Result<Self, Self::Err> {
        Self::parse(s).ok_or("unknown node status")
    }
}

/// Raw tree node row from SQLite.
#[derive(Debug, Clone)]
pub struct TreeNodeRow {
    pub id: String,
    pub tree_id: String,
    pub parent_id: Option<String>,
    pub task_id: String,
    pub depth: u32,
    pub branch_index: u32,
    pub strategy: String,
    pub worktree_path: Option<String>,
    pub branch_name: Option<String>,
    pub status: String,
    pub score: Option<f64>,
    pub summary: Option<String>,
    pub created_at: String, // RFC 3339
    pub completed_at: Option<String>,
}

impl Store {
    pub fn insert_tree_node(&self, row: &TreeNodeRow) -> StoreResult<()> {
        self.conn.execute(
            "INSERT INTO tree_nodes (id, tree_id, parent_id, task_id, depth,
             branch_index, strategy, worktree_path, branch_name, status,
             score, summary, created_at, completed_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14)",
            params![
                row.id,
                row.tree_id,
                row.parent_id,
                row.task_id,
                row.depth as i64,
                row.branch_index as i64,
                row.strategy,
                row.worktree_path,
                row.branch_name,
                row.status,
                row.score,
                row.summary,
                row.created_at,
                row.completed_at,
            ],
        )?;
        Ok(())
    }

    pub fn get_tree_node(&self, id: &str) -> StoreResult<Option<TreeNodeRow>> {
        let mut stmt = self.conn.prepare(
            "SELECT id, tree_id, parent_id, task_id, depth,
                    branch_index, strategy, worktree_path, branch_name, status,
                    score, summary, created_at, completed_at
             FROM tree_nodes WHERE id = ?1",
        )?;

        let row = stmt.query_row(params![id], |row| {
            Ok(TreeNodeRow {
                id: row.get(0)?,
                tree_id: row.get(1)?,
                parent_id: row.get(2)?,
                task_id: row.get(3)?,
                depth: row.get::<_, i64>(4)? as u32,
                branch_index: row.get::<_, i64>(5)? as u32,
                strategy: row.get(6)?,
                worktree_path: row.get(7)?,
                branch_name: row.get(8)?,
                status: row.get(9)?,
                score: row.get(10)?,
                summary: row.get(11)?,
                created_at: row.get(12)?,
                completed_at: row.get(13)?,
            })
        });

        match row {
            Ok(r) => Ok(Some(r)),
            Err(rusqlite::Error::QueryReturnedNoRows) => Ok(None),
            Err(e) => Err(e.into()),
        }
    }

    pub fn nodes_by_tree(&self, tree_id: &str) -> StoreResult<Vec<TreeNodeRow>> {
        let mut stmt = self.conn.prepare(
            "SELECT id, tree_id, parent_id, task_id, depth,
                    branch_index, strategy, worktree_path, branch_name, status,
                    score, summary, created_at, completed_at
             FROM tree_nodes
             WHERE tree_id = ?1
             ORDER BY depth ASC, branch_index ASC",
        )?;

        let rows = stmt
            .query_map(params![tree_id], |row| {
                Ok(TreeNodeRow {
                    id: row.get(0)?,
                    tree_id: row.get(1)?,
                    parent_id: row.get(2)?,
                    task_id: row.get(3)?,
                    depth: row.get::<_, i64>(4)? as u32,
                    branch_index: row.get::<_, i64>(5)? as u32,
                    strategy: row.get(6)?,
                    worktree_path: row.get(7)?,
                    branch_name: row.get(8)?,
                    status: row.get(9)?,
                    score: row.get(10)?,
                    summary: row.get(11)?,
                    created_at: row.get(12)?,
                    completed_at: row.get(13)?,
                })
            })?
            .collect::<Result<Vec<_>, _>>()?;

        Ok(rows)
    }

    pub fn update_tree_node_result(
        &self,
        id: &str,
        status: &str,
        score: Option<f64>,
        summary: Option<&str>,
        completed_at: Option<&str>,
    ) -> StoreResult<()> {
        self.conn.execute(
            "UPDATE tree_nodes SET status = ?1, score = ?2, summary = ?3, completed_at = ?4
             WHERE id = ?5",
            params![status, score, summary, completed_at, id],
        )?;
        Ok(())
    }

    pub fn prune_tree_losers(&self, tree_id: &str, winner_id: &str) -> StoreResult<usize> {
        let count = self.conn.execute(
            "UPDATE tree_nodes SET status = 'pruned'
             WHERE tree_id = ?1 AND id != ?2 AND status != 'pruned'",
            params![tree_id, winner_id],
        )?;
        Ok(count)
    }

    pub fn count_nodes_at_depth(&self, tree_id: &str, depth: u32) -> StoreResult<usize> {
        let count: i64 = self.conn.query_row(
            "SELECT count(*) FROM tree_nodes WHERE tree_id = ?1 AND depth = ?2",
            params![tree_id, depth as i64],
            |row| row.get(0),
        )?;
        Ok(count as usize)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn make_tree_node(
        id: &str,
        tree_id: &str,
        parent_id: Option<&str>,
        depth: u32,
        branch_index: u32,
    ) -> TreeNodeRow {
        TreeNodeRow {
            id: id.to_string(),
            tree_id: tree_id.to_string(),
            parent_id: parent_id.map(|s| s.to_string()),
            task_id: "task-1".to_string(),
            depth,
            branch_index,
            strategy: "default".to_string(),
            worktree_path: None,
            branch_name: None,
            status: NodeStatus::Pending.as_str().to_string(),
            score: None,
            summary: None,
            created_at: "2026-03-11T00:00:00Z".to_string(),
            completed_at: None,
        }
    }

    #[test]
    fn test_insert_and_get_tree_node() {
        let store = Store::open_in_memory().unwrap();
        let mut node = make_tree_node("node-1", "tree-1", None, 0, 0);
        node.worktree_path = Some("/tmp/wt-1".to_string());
        node.branch_name = Some("tree/tree-1/node-1".to_string());
        store.insert_tree_node(&node).unwrap();

        let found = store.get_tree_node("node-1").unwrap().unwrap();
        assert_eq!(found.id, "node-1");
        assert_eq!(found.tree_id, "tree-1");
        assert!(found.parent_id.is_none());
        assert_eq!(found.task_id, "task-1");
        assert_eq!(found.depth, 0);
        assert_eq!(found.branch_index, 0);
        assert_eq!(found.strategy, "default");
        assert_eq!(found.worktree_path.as_deref(), Some("/tmp/wt-1"));
        assert_eq!(found.branch_name.as_deref(), Some("tree/tree-1/node-1"));
        assert_eq!(found.status, "pending");
        assert!(found.score.is_none());
        assert!(found.summary.is_none());
        assert_eq!(found.created_at, "2026-03-11T00:00:00Z");
        assert!(found.completed_at.is_none());
    }

    #[test]
    fn test_get_tree_node_not_found() {
        let store = Store::open_in_memory().unwrap();
        let found = store.get_tree_node("nonexistent").unwrap();
        assert!(found.is_none());
    }

    #[test]
    fn test_nodes_by_tree() {
        let store = Store::open_in_memory().unwrap();

        // Root at depth 0
        let root = make_tree_node("node-root", "tree-1", None, 0, 0);
        // Two children at depth 1
        let child_a = make_tree_node("node-a", "tree-1", Some("node-root"), 1, 0);
        let child_b = make_tree_node("node-b", "tree-1", Some("node-root"), 1, 1);
        // Node in a different tree
        let other = make_tree_node("node-other", "tree-2", None, 0, 0);

        store.insert_tree_node(&root).unwrap();
        store.insert_tree_node(&child_b).unwrap(); // insert out of order
        store.insert_tree_node(&child_a).unwrap();
        store.insert_tree_node(&other).unwrap();

        let nodes = store.nodes_by_tree("tree-1").unwrap();
        assert_eq!(nodes.len(), 3);
        // Should be ordered by depth ASC, then branch_index ASC
        assert_eq!(nodes[0].id, "node-root");
        assert_eq!(nodes[1].id, "node-a");
        assert_eq!(nodes[2].id, "node-b");

        let other_nodes = store.nodes_by_tree("tree-2").unwrap();
        assert_eq!(other_nodes.len(), 1);
        assert_eq!(other_nodes[0].id, "node-other");
    }

    #[test]
    fn test_update_tree_node_result() {
        let store = Store::open_in_memory().unwrap();
        let node = make_tree_node("node-1", "tree-1", None, 0, 0);
        store.insert_tree_node(&node).unwrap();

        store
            .update_tree_node_result(
                "node-1",
                NodeStatus::Passed.as_str(),
                Some(0.95),
                Some("all tests passed"),
                Some("2026-03-11T01:00:00Z"),
            )
            .unwrap();

        let found = store.get_tree_node("node-1").unwrap().unwrap();
        assert_eq!(found.status, "passed");
        assert!((found.score.unwrap() - 0.95).abs() < f64::EPSILON);
        assert_eq!(found.summary.as_deref(), Some("all tests passed"));
        assert_eq!(found.completed_at.as_deref(), Some("2026-03-11T01:00:00Z"));
    }

    #[test]
    fn test_prune_tree_losers() {
        let store = Store::open_in_memory().unwrap();

        let mut node_a = make_tree_node("node-a", "tree-1", None, 0, 0);
        node_a.status = NodeStatus::Passed.as_str().to_string();
        let mut node_b = make_tree_node("node-b", "tree-1", None, 0, 1);
        node_b.status = NodeStatus::Passed.as_str().to_string();
        let mut node_c = make_tree_node("node-c", "tree-1", None, 0, 2);
        node_c.status = NodeStatus::Failed.as_str().to_string();
        // Already pruned node should not be counted
        let mut node_d = make_tree_node("node-d", "tree-1", None, 0, 3);
        node_d.status = NodeStatus::Pruned.as_str().to_string();

        store.insert_tree_node(&node_a).unwrap();
        store.insert_tree_node(&node_b).unwrap();
        store.insert_tree_node(&node_c).unwrap();
        store.insert_tree_node(&node_d).unwrap();

        let pruned = store.prune_tree_losers("tree-1", "node-a").unwrap();
        assert_eq!(pruned, 2); // node-b (passed) and node-c (failed); node-d was already pruned

        let winner = store.get_tree_node("node-a").unwrap().unwrap();
        assert_eq!(winner.status, "passed"); // winner unchanged

        let loser_b = store.get_tree_node("node-b").unwrap().unwrap();
        assert_eq!(loser_b.status, "pruned");

        let loser_c = store.get_tree_node("node-c").unwrap().unwrap();
        assert_eq!(loser_c.status, "pruned");
    }

    #[test]
    fn test_count_nodes_at_depth() {
        let store = Store::open_in_memory().unwrap();

        let root = make_tree_node("node-root", "tree-1", None, 0, 0);
        let child_a = make_tree_node("node-a", "tree-1", Some("node-root"), 1, 0);
        let child_b = make_tree_node("node-b", "tree-1", Some("node-root"), 1, 1);
        let grandchild = make_tree_node("node-gc", "tree-1", Some("node-a"), 2, 0);

        store.insert_tree_node(&root).unwrap();
        store.insert_tree_node(&child_a).unwrap();
        store.insert_tree_node(&child_b).unwrap();
        store.insert_tree_node(&grandchild).unwrap();

        assert_eq!(store.count_nodes_at_depth("tree-1", 0).unwrap(), 1);
        assert_eq!(store.count_nodes_at_depth("tree-1", 1).unwrap(), 2);
        assert_eq!(store.count_nodes_at_depth("tree-1", 2).unwrap(), 1);
        assert_eq!(store.count_nodes_at_depth("tree-1", 3).unwrap(), 0);
    }
}
