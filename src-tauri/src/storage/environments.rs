use rusqlite::{Connection, OptionalExtension, TransactionBehavior, params};
use serde::{Deserialize, Serialize};

use super::{
    SecretChange, SecretOwner, Store, StoreError, StoreResult, new_id, require_workspace,
    validate_description, validate_id, validate_name,
};

pub const VARIABLE_VALUE_LIMIT: usize = 64 * 1024;

pub fn valid_variable_name(name: &str) -> bool {
    !name.is_empty()
        && name.len() <= 80
        && name
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'_' | b'-' | b'.'))
}

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(tag = "kind", rename_all = "snake_case", deny_unknown_fields)]
pub enum VariableScope {
    Global,
    Collection { id: String },
    Environment { id: String },
}

impl VariableScope {
    fn ids(&self) -> (Option<&str>, Option<&str>) {
        match self {
            Self::Global => (None, None),
            Self::Collection { id } => (Some(id), None),
            Self::Environment { id } => (None, Some(id)),
        }
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Environment {
    pub id: String,
    pub name: String,
    pub position: i64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Variable {
    pub id: String,
    pub scope: VariableScope,
    pub name: String,
    pub value: Option<String>,
    pub description: Option<String>,
    pub enabled: bool,
    pub secret: bool,
    pub persistent: bool,
    pub has_value: bool,
    pub position: i64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EnvironmentState {
    pub active_id: Option<String>,
    pub environments: Vec<Environment>,
    pub variables: Vec<Variable>,
    pub cleanup_pending: bool,
}

#[derive(Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case", deny_unknown_fields)]
pub enum EnvironmentChange {
    Create { name: String },
    Rename { id: String, name: String },
    Duplicate { id: String },
    Delete { id: String },
    Select { id: Option<String> },
}

#[derive(Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case", deny_unknown_fields)]
pub enum VariableChange {
    Save {
        input: VariableInput,
        secret: SecretChange,
    },
    Delete {
        id: String,
    },
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct VariableInput {
    pub scope: VariableScope,
    pub id: Option<String>,
    pub name: String,
    pub value: Option<String>,
    pub description: Option<String>,
    pub enabled: bool,
    pub secret: bool,
}

pub(super) fn check_scope(
    db: &Connection,
    workspace: &str,
    scope: &VariableScope,
) -> StoreResult<()> {
    match scope {
        VariableScope::Global => require_workspace(db, workspace),
        VariableScope::Collection { id } => {
            validate_id(id)?;
            db.query_row(
                "SELECT 1 FROM collections WHERE id = ?1 AND workspace_id = ?2",
                params![id, workspace],
                |_| Ok(()),
            )?;
            Ok(())
        }
        VariableScope::Environment { id } => {
            validate_id(id)?;
            db.query_row(
                "SELECT 1 FROM environments WHERE id = ?1 AND workspace_id = ?2",
                params![id, workspace],
                |_| Ok(()),
            )?;
            Ok(())
        }
    }
}

pub(super) fn variables(db: &Connection, workspace: &str) -> StoreResult<Vec<Variable>> {
    let mut statement = db.prepare(
        "SELECT v.id, v.collection_id, v.environment_id, v.name, v.value, v.description, v.enabled,
                v.secret, v.position, EXISTS (SELECT 1 FROM credential_refs c WHERE
                c.workspace_id = v.workspace_id AND c.kind = 'variable' AND c.owner_id = v.id AND c.slot = 'value')
         FROM variables v WHERE v.workspace_id = ?1 ORDER BY v.position, v.id",
    )?;
    let records = statement.query_map([workspace], |row| {
        let collection = row.get::<_, Option<String>>(1)?;
        let environment = row.get::<_, Option<String>>(2)?;
        let scope = match (collection, environment) {
            (Some(id), _) => VariableScope::Collection { id },
            (_, Some(id)) => VariableScope::Environment { id },
            _ => VariableScope::Global,
        };
        Ok(Variable {
            id: row.get(0)?,
            scope,
            name: row.get(3)?,
            value: row.get(4)?,
            description: row.get(5)?,
            enabled: row.get(6)?,
            secret: row.get(7)?,
            position: row.get(8)?,
            persistent: row.get(9)?,
            has_value: false,
        })
    })?;
    Ok(records.collect::<rusqlite::Result<_>>()?)
}

impl Store {
    pub fn environments(&self, workspace: &str) -> StoreResult<EnvironmentState> {
        require_workspace(&self.connection, workspace)?;
        let mut query = self.connection.prepare("SELECT id, name, position FROM environments WHERE workspace_id = ?1 ORDER BY position, id")?;
        let environments = query
            .query_map([workspace], |row| {
                Ok(Environment {
                    id: row.get(0)?,
                    name: row.get(1)?,
                    position: row.get(2)?,
                })
            })?
            .collect::<rusqlite::Result<_>>()?;
        let active_id = self
            .connection
            .query_row(
                "SELECT environment_id FROM active_environments WHERE workspace_id = ?1",
                [workspace],
                |row| row.get(0),
            )
            .optional()?;
        let mut variables = variables(&self.connection, workspace)?;
        for variable in &mut variables {
            variable.has_value = !variable.secret
                || variable.persistent
                || self.session_values.contains_key(&SecretOwner::new(
                    workspace,
                    "variable",
                    &variable.id,
                    "value",
                ));
        }
        let cleanup_pending = self.connection.query_row(
            "SELECT EXISTS (SELECT 1 FROM credential_cleanup)",
            [],
            |row| row.get(0),
        )?;
        Ok(EnvironmentState {
            active_id,
            environments,
            variables,
            cleanup_pending,
        })
    }

    pub fn change_environment(
        &mut self,
        workspace: &str,
        change: EnvironmentChange,
    ) -> StoreResult<EnvironmentState> {
        let db = self
            .connection
            .transaction_with_behavior(TransactionBehavior::Immediate)?;
        require_workspace(&db, workspace)?;
        match change {
            EnvironmentChange::Create { name } => {
                insert_environment(&db, workspace, validate_name(&name)?)?;
            }
            EnvironmentChange::Rename { id, name } => {
                check_environment(&db, workspace, &id)?;
                db.execute(
                    "UPDATE environments SET name = ?1 WHERE id = ?2 AND workspace_id = ?3",
                    params![validate_name(&name)?, id, workspace],
                )?;
            }
            EnvironmentChange::Duplicate { id } => {
                check_environment(&db, workspace, &id)?;
                let name: String = db.query_row(
                    "SELECT name FROM environments WHERE id = ?1 AND workspace_id = ?2",
                    params![id, workspace],
                    |row| row.get(0),
                )?;
                let name = format!(
                    "{} copy",
                    name.chars().take(75).collect::<String>().trim_end()
                );
                let target = insert_environment(&db, workspace, &name)?;
                for variable in variables(&db, workspace)? {
                    if variable.scope == (VariableScope::Environment { id: id.clone() }) {
                        db.execute("INSERT INTO variables VALUES (?1, ?2, NULL, ?3, ?4, ?5, ?6, ?7, ?8, ?9)",
                            params![new_id(), workspace, target, variable.name, variable.value, variable.description, variable.enabled, variable.secret, variable.position])?;
                    }
                }
            }
            EnvironmentChange::Delete { id } => {
                check_environment(&db, workspace, &id)?;
                db.execute(
                    "DELETE FROM environments WHERE id = ?1 AND workspace_id = ?2",
                    params![id, workspace],
                )?;
            }
            EnvironmentChange::Select { id: Some(id) } => {
                check_environment(&db, workspace, &id)?;
                db.execute("INSERT INTO active_environments VALUES (?1, ?2)
                    ON CONFLICT(workspace_id) DO UPDATE SET environment_id = excluded.environment_id", params![workspace, id])?;
            }
            EnvironmentChange::Select { id: None } => {
                db.execute(
                    "DELETE FROM active_environments WHERE workspace_id = ?1",
                    [workspace],
                )?;
            }
        }
        db.commit()?;
        self.prune_sessions();
        self.environments(workspace)
    }

    pub fn save_variable(
        &mut self,
        workspace: &str,
        input: VariableInput,
        mut change: SecretChange,
    ) -> StoreResult<EnvironmentState> {
        let id = validate_variable(&self.connection, workspace, &input)?;
        if input.secret && input.value.is_some() {
            return Err(StoreError::InvalidInput {
                field: "variable value",
            });
        }
        if !input.secret {
            change = SecretChange::Clear;
        }
        let owner = SecretOwner::new(workspace, "variable", &id, "value");
        self.update_secret(owner, change, |db| {
            validate_variable(db, workspace, &input)?;
            write_variable(db, workspace, &id, &input)
        })?;
        self.environments(workspace)
    }

    pub fn reveal_variable(&self, workspace: &str, id: &str) -> StoreResult<String> {
        require_workspace(&self.connection, workspace)?;
        validate_id(id)?;
        self.connection.query_row(
            "SELECT 1 FROM variables WHERE workspace_id = ?1 AND id = ?2 AND secret = 1",
            params![workspace, id],
            |_| Ok(()),
        )?;
        self.read_secret(&SecretOwner::new(workspace, "variable", id, "value"))
    }

    pub fn delete_variable(&mut self, workspace: &str, id: &str) -> StoreResult<EnvironmentState> {
        require_workspace(&self.connection, workspace)?;
        validate_id(id)?;
        if self.connection.execute(
            "DELETE FROM variables WHERE workspace_id = ?1 AND id = ?2",
            params![workspace, id],
        )? == 0
        {
            return Err(StoreError::NotFound);
        }
        self.prune_sessions();
        self.environments(workspace)
    }
}

fn check_environment(db: &Connection, workspace: &str, id: &str) -> StoreResult<()> {
    check_scope(
        db,
        workspace,
        &VariableScope::Environment { id: id.to_owned() },
    )
}

pub(super) fn insert_environment(
    db: &Connection,
    workspace: &str,
    name: &str,
) -> StoreResult<String> {
    let id = new_id();
    db.execute(
        "INSERT INTO environments SELECT ?1, ?2, ?3, COALESCE(MAX(position) + 1, 0)
        FROM environments WHERE workspace_id = ?2",
        params![id, workspace, name],
    )?;
    Ok(id)
}

pub(super) fn validate_variable(
    db: &Connection,
    workspace: &str,
    input: &VariableInput,
) -> StoreResult<String> {
    check_scope(db, workspace, &input.scope)?;
    validate_description(input.description.as_deref())?;
    if !valid_variable_name(&input.name) {
        return Err(StoreError::InvalidInput {
            field: "variable name",
        });
    }
    if input
        .value
        .as_ref()
        .is_some_and(|value| value.len() > VARIABLE_VALUE_LIMIT)
        || (!input.secret && input.value.is_none())
    {
        return Err(StoreError::InvalidInput {
            field: "variable value",
        });
    }
    let (collection, environment) = input.scope.ids();
    let id = if let Some(id) = &input.id {
        validate_id(id)?;
        db.query_row("SELECT 1 FROM variables WHERE workspace_id = ?1 AND id = ?2 AND collection_id IS ?3 AND environment_id IS ?4",
            params![workspace, id, collection, environment], |_| Ok(()))?;
        id.clone()
    } else {
        new_id()
    };
    if db.query_row("SELECT 1 FROM variables WHERE workspace_id = ?1 AND collection_id IS ?2 AND environment_id IS ?3 AND name = ?4 AND id <> ?5",
        params![workspace, collection, environment, input.name, id], |_| Ok(())).optional()?.is_some() {
        return Err(StoreError::InvalidInput { field: "duplicate variable name" });
    }
    Ok(id)
}

pub(super) fn write_variable(
    db: &Connection,
    workspace: &str,
    id: &str,
    input: &VariableInput,
) -> StoreResult<()> {
    let (collection, environment) = input.scope.ids();
    let value = if input.secret {
        None
    } else {
        input.value.as_deref()
    };
    db.execute("INSERT INTO variables SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, COALESCE(MAX(position) + 1, 0)
         FROM variables WHERE workspace_id = ?2 AND collection_id IS ?3 AND environment_id IS ?4
         ON CONFLICT(id) DO UPDATE SET name = excluded.name, value = excluded.value, description = excluded.description,
         enabled = excluded.enabled, secret = excluded.secret",
        params![id, workspace, collection, environment, input.name, value, input.description, input.enabled, input.secret])?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::storage::WorkspaceChange;

    #[test]
    fn environments_and_variable_scopes_survive_reopen() {
        let temp = tempfile::tempdir().unwrap();
        let path = temp.path().join("environment.sqlite3");
        let mut store = Store::open(&path).unwrap();
        let workspace = store.initialize(None).unwrap().active_id;
        let state = store
            .change_environment(
                &workspace,
                EnvironmentChange::Create {
                    name: "Develop".into(),
                },
            )
            .unwrap();
        let selected = state.environments[0].id.clone();
        store
            .change_environment(
                &workspace,
                EnvironmentChange::Select {
                    id: Some(selected.clone()),
                },
            )
            .unwrap();
        let input = VariableInput {
            scope: VariableScope::Environment {
                id: selected.clone(),
            },
            id: None,
            name: "server".into(),
            value: Some("example".into()),
            description: None,
            enabled: true,
            secret: false,
        };
        let id = validate_variable(&store.connection, &workspace, &input).unwrap();
        write_variable(&store.connection, &workspace, &id, &input).unwrap();
        assert!(validate_variable(&store.connection, &workspace, &input).is_err());
        let other = store
            .change_workspace(WorkspaceChange::Create {
                name: "Other".into(),
                description: None,
            })
            .unwrap();
        let other = other
            .workspaces
            .iter()
            .find(|row| row.id != workspace)
            .unwrap();
        assert!(
            store
                .change_environment(
                    &other.id,
                    EnvironmentChange::Select {
                        id: Some(selected.clone())
                    }
                )
                .is_err()
        );
        drop(store);

        let mut store = Store::open(&path).unwrap();
        let state = store.environments(&workspace).unwrap();
        assert_eq!(state.active_id.as_deref(), Some(selected.as_str()));
        assert_eq!(state.variables[0].value.as_deref(), Some("example"));
        let state = store
            .change_environment(
                &workspace,
                EnvironmentChange::Duplicate {
                    id: selected.clone(),
                },
            )
            .unwrap();
        assert_eq!(state.variables.len(), 2);
        let state = store
            .change_environment(&workspace, EnvironmentChange::Delete { id: selected })
            .unwrap();
        assert!(state.active_id.is_none());
        assert_eq!(state.variables.len(), 1);
    }
}
