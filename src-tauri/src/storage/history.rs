use rusqlite::{TransactionBehavior, params};

use super::{
    HistoryEntry, HistoryOutcome, RecordExecution, Store, StoreError, StoreResult, history_origin,
    new_id, require_workspace, safe_history_method, tree::request_in_workspace, validate_id,
};

pub const HISTORY_LIMIT: u32 = 1_000;

impl Store {
    pub fn record_execution(&mut self, record: RecordExecution) -> StoreResult<()> {
        let database = self
            .connection
            .transaction_with_behavior(TransactionBehavior::Immediate)?;
        let workspace = &record.scope.workspace_id;
        require_workspace(&database, workspace)?;
        let request = match &record.scope.request_id {
            Some(id) if request_in_workspace(&database, workspace, id)? => Some(id),
            _ => None,
        };
        if !record.duration_ms.is_finite() || record.duration_ms < 0.0 {
            return Err(StoreError::InvalidInput { field: "duration" });
        }
        let (outcome, status, size, category) = match record.outcome {
            HistoryOutcome::Completed {
                status,
                decoded_bytes,
            } => ("completed", Some(status), Some(decoded_bytes as i64), None),
            HistoryOutcome::Cancelled => ("cancelled", None, None, None),
            HistoryOutcome::Failed(error) => {
                let code = serde_json::to_value(error).map_err(|_| StoreError::Storage)?;
                (
                    "failed",
                    None,
                    None,
                    code.get("code")
                        .and_then(|value| value.as_str())
                        .map(str::to_owned),
                )
            }
        };
        database.execute(
            "INSERT INTO history VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)",
            params![
                new_id(),
                workspace,
                request,
                safe_history_method(&record.method),
                history_origin(&record.origin, record.scope.hide_url),
                record.executed_at,
                outcome,
                status,
                record.duration_ms,
                size,
                category
            ],
        )?;
        database.execute(
            "DELETE FROM history WHERE id IN (
                SELECT id FROM history WHERE workspace_id = ?1
                ORDER BY executed_at DESC, rowid DESC LIMIT -1 OFFSET ?2
             )",
            params![workspace, HISTORY_LIMIT],
        )?;
        database.commit()?;
        Ok(())
    }

    pub fn history(&self, workspace: &str) -> StoreResult<Vec<HistoryEntry>> {
        require_workspace(&self.connection, workspace)?;
        let mut query = self.connection.prepare(
            "SELECT id, request_id, method, url, executed_at, outcome, status, duration_ms, decoded_bytes, error_category
             FROM history WHERE workspace_id = ?1 ORDER BY executed_at DESC, rowid DESC LIMIT ?2",
        )?;
        Ok(query
            .query_map(params![workspace, HISTORY_LIMIT], |row| {
                Ok(HistoryEntry {
                    id: row.get(0)?,
                    request_id: row.get(1)?,
                    method: row.get(2)?,
                    url: row.get(3)?,
                    executed_at: row.get(4)?,
                    outcome: row.get(5)?,
                    status: row.get(6)?,
                    duration_ms: row.get(7)?,
                    decoded_bytes: row.get(8)?,
                    error_category: row.get(9)?,
                })
            })?
            .collect::<rusqlite::Result<Vec<_>>>()?)
    }

    pub fn delete_history(&self, workspace: &str, id: Option<&str>) -> StoreResult<()> {
        require_workspace(&self.connection, workspace)?;
        if let Some(id) = id {
            validate_id(id)?;
            if self.connection.execute(
                "DELETE FROM history WHERE workspace_id = ?1 AND id = ?2",
                params![workspace, id],
            )? == 0
            {
                return Err(StoreError::NotFound);
            }
        } else {
            self.connection
                .execute("DELETE FROM history WHERE workspace_id = ?1", [workspace])?;
        }
        Ok(())
    }
}
