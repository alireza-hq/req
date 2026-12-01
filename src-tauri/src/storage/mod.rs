mod auth;
mod credentials;
mod environments;
mod export_curl;
mod history;
mod model;
mod portability;
mod privacy;
#[cfg(test)]
mod repository_tests;
mod resolution;
mod tree;
mod worker;
mod workspaces;

pub use auth::{AuthProfile, RequestSecret};
pub use credentials::{CredentialStore, SecretChange, SecretOwner};
pub use environments::*;
pub use export_curl::{CurlExport, CurlExportOptions};
pub use model::*;
pub use portability::{ConflictChoice, ImportOutcome};
pub(crate) use privacy::saved_url;
pub(crate) use privacy::sensitive_name;
pub use privacy::{history_origin, safe_history_method};
pub use resolution::{ExecutionContext, RequestPreview};
use rusqlite::{Connection, Error as SqlError, ErrorCode, OptionalExtension, TransactionBehavior};
use serde::Serialize;
use std::{
    path::Path,
    time::{Duration, SystemTime, UNIX_EPOCH},
};
use uuid::Uuid;
pub use worker::Database;

pub fn now_ms() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |duration| {
            i64::try_from(duration.as_millis()).unwrap_or(i64::MAX)
        })
}

fn new_id() -> String {
    Uuid::new_v4().to_string()
}

fn validate_id(id: &str) -> StoreResult<()> {
    if id.len() == 36 && Uuid::parse_str(id).is_ok_and(|value| value.to_string() == id) {
        Ok(())
    } else {
        Err(StoreError::InvalidInput {
            field: "identifier",
        })
    }
}

fn validate_name(name: &str) -> StoreResult<&str> {
    let name = name.trim();
    if name.is_empty() || name.chars().count() > 80 || name.chars().any(char::is_control) {
        Err(StoreError::InvalidInput { field: "name" })
    } else {
        Ok(name)
    }
}

fn validate_description(description: Option<&str>) -> StoreResult<()> {
    if description.is_some_and(|value| value.len() > 4096 || value.contains('\0')) {
        return Err(StoreError::InvalidInput {
            field: "description",
        });
    }
    Ok(())
}

fn require_workspace(database: &Connection, workspace: &str) -> StoreResult<()> {
    validate_id(workspace)?;
    database
        .query_row(
            "SELECT 1 FROM workspaces WHERE id = ?1",
            [workspace],
            |_| Ok(()),
        )
        .optional()?
        .ok_or(StoreError::NotFound)
}

const MIGRATIONS: &[&str] = &[
    include_str!("migrations/001_workspace.sql"),
    include_str!("migrations/002_history.sql"),
    include_str!("migrations/003_environments.sql"),
];

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(tag = "code", rename_all = "snake_case")]
pub enum StoreError {
    Unavailable,
    Migration,
    NewerSchema,
    Busy,
    InvalidInput { field: &'static str },
    NotFound,
    InvalidMove,
    LastWorkspace,
    Conflict,
    Storage,
    CredentialUnavailable,
    CredentialMissing,
    CredentialTooLarge,
}

impl From<SqlError> for StoreError {
    fn from(error: SqlError) -> Self {
        match error {
            SqlError::QueryReturnedNoRows => Self::NotFound,
            SqlError::SqliteFailure(error, _) => match error.code {
                ErrorCode::DatabaseBusy | ErrorCode::DatabaseLocked => Self::Busy,
                ErrorCode::ConstraintViolation => Self::Conflict,
                _ => Self::Storage,
            },
            _ => Self::Storage,
        }
    }
}

pub type StoreResult<T> = Result<T, StoreError>;

pub struct Store {
    connection: Connection,
    credentials: Box<dyn CredentialStore>,
    session_values: std::collections::HashMap<SecretOwner, String>,
}

impl Store {
    pub fn open(path: &Path) -> StoreResult<Self> {
        Self::open_with_credentials(path, Box::new(credentials::NativeCredentials))
    }

    pub fn open_with_credentials(
        path: &Path,
        credentials: Box<dyn CredentialStore>,
    ) -> StoreResult<Self> {
        let parent = path.parent().ok_or(StoreError::Unavailable)?;
        std::fs::create_dir_all(parent).map_err(|_| StoreError::Unavailable)?;
        let mut connection = Connection::open(path).map_err(|_| StoreError::Unavailable)?;
        connection.busy_timeout(Duration::from_secs(5))?;
        connection.pragma_update(None, "foreign_keys", true)?;
        migrate(&mut connection)?;
        let store = Self {
            connection,
            credentials,
            session_values: Default::default(),
        };
        store
            .connection
            .pragma_update(None, "journal_mode", "WAL")?;
        Ok(store)
    }
}

fn migrate(connection: &mut Connection) -> StoreResult<()> {
    let schema = connection.transaction_with_behavior(TransactionBehavior::Immediate)?;
    let current: u32 = schema
        .pragma_query_value(None, "user_version", |row| row.get(0))
        .map_err(|_| StoreError::Migration)?;
    let current = current as usize;
    if current > MIGRATIONS.len() {
        return Err(StoreError::NewerSchema);
    }
    for (index, migration) in MIGRATIONS.iter().enumerate().skip(current) {
        schema
            .execute_batch(migration)
            .map_err(|_| StoreError::Migration)?;
        schema
            .pragma_update(None, "user_version", index as u32 + 1)
            .map_err(|_| StoreError::Migration)?;
    }
    schema.commit().map_err(|_| StoreError::Migration)
}

#[cfg(test)]
mod migration_tests {
    use super::*;
    use rusqlite::params;

    #[test]
    fn initializes_once_and_preserves_records_across_reopen() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("req.sqlite3");
        {
            let db = Store::open(&path).unwrap();
            let connection = db.connection;
            assert_eq!(
                connection
                    .pragma_query_value(None, "user_version", |row| row.get::<_, u32>(0))
                    .unwrap(),
                MIGRATIONS.len() as u32
            );
            assert!(
                connection
                    .pragma_query_value(None, "foreign_keys", |row| row.get::<_, bool>(0))
                    .unwrap()
            );
            assert_eq!(
                connection
                    .pragma_query_value(None, "journal_mode", |row| row.get::<_, String>(0))
                    .unwrap(),
                "wal"
            );
            connection
                .execute("UPDATE workspaces SET name = ?1", ["My local workspace"])
                .unwrap();
            assert!(
                connection
                    .execute(
                        "INSERT INTO collections VALUES (?1, ?2, ?3, NULL, 0, 0, 0)",
                        params!["collection", "missing", "Invalid"],
                    )
                    .is_err()
            );
        }
        let db = Store::open(&path).unwrap();
        let rows: (String, i64) = db
            .connection
            .query_row("SELECT MIN(name), COUNT(*) FROM workspaces", [], |row| {
                Ok((row.get(0)?, row.get(1)?))
            })
            .unwrap();
        assert_eq!(rows, ("My local workspace".into(), 1));
    }

    #[test]
    fn upgrades_version_one_and_refuses_a_newer_schema() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("upgrade.sqlite3");
        let first = Connection::open(&path).unwrap();
        first.execute_batch(MIGRATIONS[0]).unwrap();
        first.pragma_update(None, "user_version", 1).unwrap();
        drop(first);
        let db = Store::open(&path).unwrap();
        assert_eq!(
            db.connection
                .query_row("SELECT COUNT(*) FROM history", [], |row| row
                    .get::<_, i64>(0))
                .unwrap(),
            0
        );
        db.connection
            .pragma_update(None, "user_version", 99)
            .unwrap();
        drop(db);
        assert!(matches!(Store::open(&path), Err(StoreError::NewerSchema)));
        assert_eq!(
            Connection::open(&path)
                .unwrap()
                .pragma_query_value(None, "user_version", |r| r.get::<_, i64>(0))
                .unwrap(),
            99
        );
    }

    #[test]
    fn migration_failure_does_not_replace_user_data() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("broken.sqlite3");
        let first = Connection::open(&path).unwrap();
        first
            .execute_batch(
                "CREATE TABLE workspaces (sentinel TEXT); INSERT INTO workspaces VALUES ('keep')",
            )
            .unwrap();
        drop(first);
        assert!(matches!(Store::open(&path), Err(StoreError::Migration)));
        let connection = Connection::open(&path).unwrap();
        assert_eq!(
            connection
                .query_row("SELECT sentinel FROM workspaces", [], |row| row
                    .get::<_, String>(0))
                .unwrap(),
            "keep"
        );
    }
}
