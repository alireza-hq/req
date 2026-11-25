use rusqlite::{OptionalExtension, Row, TransactionBehavior, params};

use super::{
    Entry, ExecutionOptions, Preferences, Store, StoreError, StoreResult, WorkspaceChange,
    WorkspaceState, new_id, now_ms, require_workspace, validate_description, validate_name,
};

pub(super) fn entry(row: &Row<'_>) -> rusqlite::Result<Entry> {
    Ok(Entry {
        id: row.get(0)?,
        name: row.get(1)?,
        description: row.get(2)?,
        position: row.get(3)?,
        created_at: row.get(4)?,
        modified_at: row.get(5)?,
    })
}

pub(super) fn validate_execution(value: ExecutionOptions) -> StoreResult<()> {
    if !(1..=600_000).contains(&value.timeout_ms) || value.max_redirects > 30 {
        return Err(StoreError::InvalidInput {
            field: "execution options",
        });
    }
    Ok(())
}

fn validate_preferences(value: &Preferences) -> StoreResult<()> {
    if !matches!(value.theme.as_str(), "dark" | "light")
        || !(180..=390).contains(&value.sidebar_width)
        || !(30..=70).contains(&value.request_percent)
    {
        return Err(StoreError::InvalidInput {
            field: "preferences",
        });
    }
    validate_execution(value.execution)
}

impl Store {
    pub fn initialize(&mut self, legacy: Option<Preferences>) -> StoreResult<WorkspaceState> {
        let preferences = legacy
            .filter(|candidate| validate_preferences(candidate).is_ok())
            .unwrap_or_default();
        self.connection.execute(
            "INSERT INTO preferences
             SELECT 1, (SELECT id FROM workspaces ORDER BY position, id LIMIT 1), ?1, ?2, ?3, ?4, ?5, ?6
             WHERE NOT EXISTS (SELECT 1 FROM preferences WHERE singleton = 1)",
            params![preferences.theme, preferences.sidebar_width, preferences.request_percent,
                preferences.execution.timeout_ms, preferences.execution.follow_redirects, preferences.execution.max_redirects],
        )?;
        self.workspace_state()
    }

    fn workspace_state(&self) -> StoreResult<WorkspaceState> {
        let mut query = self.connection.prepare(
            "SELECT id, name, description, position, created_at, modified_at FROM workspaces ORDER BY position, id",
        )?;
        let workspaces = query
            .query_map([], entry)?
            .collect::<rusqlite::Result<Vec<_>>>()?;
        let (active, preferences) = self.connection.query_row(
            "SELECT active_workspace, theme, sidebar_width, request_percent, timeout_ms, follow_redirects, max_redirects
             FROM preferences WHERE singleton = 1", [], |row| {
                Ok((row.get::<_, Option<String>>(0)?, Preferences {
                    theme: row.get(1)?,
                    sidebar_width: row.get(2)?,
                    request_percent: row.get(3)?,
                    execution: ExecutionOptions {
                        timeout_ms: row.get(4)?, follow_redirects: row.get(5)?, max_redirects: row.get(6)?,
                    },
                }))
            },
        )?;
        let active_id = active
            .or_else(|| workspaces.first().map(|workspace| workspace.id.clone()))
            .ok_or(StoreError::Unavailable)?;
        let tree = self.tree_for(&active_id)?;
        Ok(WorkspaceState {
            workspaces,
            active_id,
            preferences,
            tree,
        })
    }

    pub fn change_workspace(&mut self, change: WorkspaceChange) -> StoreResult<WorkspaceState> {
        let transaction = self
            .connection
            .transaction_with_behavior(TransactionBehavior::Immediate)?;
        match change {
            WorkspaceChange::Create { name, description } => {
                let name = validate_name(&name)?;
                validate_description(description.as_deref())?;
                let id = new_id();
                transaction.execute(
                    "INSERT INTO workspaces
                     SELECT ?1, ?2, ?3, COALESCE(MAX(position) + 1, 0), ?4, ?4 FROM workspaces",
                    params![id, name, description, now_ms()],
                )?;
            }
            WorkspaceChange::Rename { id, name } => {
                require_workspace(&transaction, &id)?;
                transaction.execute(
                    "UPDATE workspaces SET name = ?1, modified_at = ?2 WHERE id = ?3",
                    params![validate_name(&name)?, now_ms(), id],
                )?;
            }
            WorkspaceChange::Select { id } => {
                require_workspace(&transaction, &id)?;
                transaction.execute(
                    "UPDATE preferences SET active_workspace = ?1 WHERE singleton = 1",
                    [&id],
                )?;
            }
            WorkspaceChange::Delete { id } => {
                require_workspace(&transaction, &id)?;
                let replacement: String = transaction
                    .query_row(
                        "SELECT id FROM workspaces WHERE id != ?1 ORDER BY position, id LIMIT 1",
                        [&id],
                        |row| row.get(0),
                    )
                    .optional()?
                    .ok_or(StoreError::LastWorkspace)?;
                transaction.execute(
                    "UPDATE preferences SET active_workspace = ?1 WHERE active_workspace = ?2",
                    params![replacement, id],
                )?;
                transaction.execute("DELETE FROM workspaces WHERE id = ?1", [&id])?;
            }
        }
        transaction.commit()?;
        self.workspace_state()
    }

    pub fn save_preferences(&self, value: &Preferences) -> StoreResult<()> {
        validate_preferences(value)?;
        let changed = self.connection.execute(
            "UPDATE preferences SET theme = ?1, sidebar_width = ?2, request_percent = ?3,
             timeout_ms = ?4, follow_redirects = ?5, max_redirects = ?6 WHERE singleton = 1",
            params![
                value.theme,
                value.sidebar_width,
                value.request_percent,
                value.execution.timeout_ms,
                value.execution.follow_redirects,
                value.execution.max_redirects
            ],
        )?;
        if changed == 0 {
            return Err(StoreError::Unavailable);
        }
        Ok(())
    }
}
