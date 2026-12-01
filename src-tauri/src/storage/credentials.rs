use keyring::v1::Error;
use keyring_core::Entry;
use rusqlite::{Connection, OptionalExtension, TransactionBehavior, params};
use serde::Deserialize;

use super::{Store, StoreError, StoreResult, new_id, now_ms};

pub trait CredentialStore: Send {
    fn write(&self, target: &str, value: &str) -> StoreResult<()>;
    fn read(&self, target: &str) -> StoreResult<String>;
    fn delete(&self, target: &str) -> StoreResult<()>;
}

pub(super) struct NativeCredentials;

impl NativeCredentials {
    fn entry(target: &str) -> keyring_core::Result<Entry> {
        #[cfg(target_os = "windows")]
        {
            if keyring::v1::Entry::store_status().is_err() {
                return Err(Error::NoDefaultStore);
            }
            Entry::new_with_modifiers(
                target,
                "Req",
                &std::collections::HashMap::from([("target", target), ("persistence", "local")]),
            )
        }
        #[cfg(not(target_os = "windows"))]
        {
            keyring::v1::Entry::new(target, "Req").map(|entry| entry.inner)
        }
    }
}

fn native_error(error: Error) -> StoreError {
    match error {
        Error::NoEntry => StoreError::CredentialMissing,
        Error::TooLong(..) => StoreError::CredentialTooLarge,
        _ => StoreError::CredentialUnavailable,
    }
}

impl CredentialStore for NativeCredentials {
    fn write(&self, target: &str, value: &str) -> StoreResult<()> {
        Self::entry(target)
            .and_then(|entry| entry.set_password(value))
            .map_err(native_error)
    }

    fn read(&self, target: &str) -> StoreResult<String> {
        Self::entry(target)
            .and_then(|entry| entry.get_password())
            .map_err(native_error)
    }

    fn delete(&self, target: &str) -> StoreResult<()> {
        match Self::entry(target).and_then(|entry| entry.delete_credential()) {
            Ok(()) | Err(Error::NoEntry) => Ok(()),
            Err(error) => Err(native_error(error)),
        }
    }
}

#[derive(Clone, Debug, Hash, PartialEq, Eq)]
pub struct SecretOwner {
    pub(super) workspace: String,
    pub(super) kind: &'static str,
    pub(super) id: String,
    pub(super) slot: String,
}

impl SecretOwner {
    pub(super) fn new(workspace: &str, kind: &'static str, id: &str, slot: &str) -> Self {
        Self {
            workspace: workspace.into(),
            kind,
            id: id.into(),
            slot: slot.into(),
        }
    }

    pub(super) fn target(&self, db: &Connection) -> StoreResult<Option<String>> {
        let target = db.query_row(
            "SELECT target FROM credential_refs WHERE workspace_id = ?1 AND kind = ?2 AND owner_id = ?3 AND slot = ?4",
            params![self.workspace, self.kind, self.id, self.slot], |row| row.get(0),
        ).optional()?;
        Ok(target)
    }

    pub(super) fn remove_ref(&self, db: &Connection) -> StoreResult<()> {
        db.execute(
            "DELETE FROM credential_refs WHERE workspace_id = ?1 AND kind = ?2 AND owner_id = ?3 AND slot = ?4",
            params![self.workspace, self.kind, self.id, self.slot],
        )?;
        Ok(())
    }
}

fn vault_instance(db: &Connection) -> StoreResult<String> {
    let id: String = db.query_row("SELECT id FROM vault_instance", [], |row| row.get(0))?;
    if id.len() != 32 || !id.bytes().all(|byte| byte.is_ascii_hexdigit()) {
        return Err(StoreError::Storage);
    }
    Ok(id)
}

fn valid_target(target: &str, instance: &str, owner: Option<&SecretOwner>) -> bool {
    let parts: Vec<_> = target.split('/').collect();
    let ["app.req.desktop", namespace, workspace, kind, id, key] = parts.as_slice() else {
        return false;
    };
    *namespace == instance
        && matches!(*kind, "variable" | "request" | "folder" | "collection")
        && [workspace, id, key]
            .into_iter()
            .all(|value| super::validate_id(value).is_ok())
        && owner.is_none_or(|owner| {
            owner.workspace == *workspace && owner.kind == *kind && owner.id == *id
        })
}

#[derive(Default, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case", deny_unknown_fields)]
pub enum SecretChange {
    #[default]
    Keep,
    Session {
        value: String,
    },
    Persistent {
        value: String,
    },
    Clear,
}

impl Store {
    pub(super) fn stage_credential(&self, owner: &SecretOwner) -> StoreResult<String> {
        let instance = vault_instance(&self.connection)?;
        let target = format!(
            "app.req.desktop/{instance}/{}/{}/{}/{}",
            owner.workspace,
            owner.kind,
            owner.id,
            new_id()
        );
        self.connection.execute(
            "INSERT INTO credential_cleanup VALUES (?1, ?2)",
            params![target, now_ms().saturating_add(600_000)],
        )?;
        Ok(target)
    }

    pub(super) fn expedite_credential_cleanup(&mut self, targets: &[String]) {
        for target in targets {
            let _ = self.connection.execute(
                "UPDATE credential_cleanup SET ready_at = 0 WHERE target = ?1",
                [target],
            );
        }
        let _ = self.cleanup_credentials();
    }

    pub(super) fn read_secret(&self, owner: &SecretOwner) -> StoreResult<String> {
        if let Some(value) = self.session_values.get(owner) {
            return Ok(value.clone());
        }
        let target = owner
            .target(&self.connection)?
            .ok_or(StoreError::CredentialMissing)?;
        if !valid_target(&target, &vault_instance(&self.connection)?, Some(owner)) {
            return Err(StoreError::CredentialUnavailable);
        }
        self.credentials.read(&target)
    }

    pub fn cleanup_credentials(&mut self) -> StoreResult<bool> {
        self.prune_sessions();
        let db = self
            .connection
            .transaction_with_behavior(TransactionBehavior::Immediate)?;
        let targets = {
            let mut query = db.prepare("SELECT target FROM credential_cleanup WHERE ready_at <= ?1 ORDER BY ready_at LIMIT 32")?;
            query
                .query_map([now_ms()], |row| row.get::<_, String>(0))?
                .collect::<rusqlite::Result<Vec<_>>>()?
        };
        let instance = vault_instance(&db)?;
        for target in targets {
            if valid_target(&target, &instance, None) && self.credentials.delete(&target).is_ok() {
                db.execute("DELETE FROM credential_cleanup WHERE target = ?1", [target])?;
            }
        }
        let pending = db.query_row(
            "SELECT EXISTS (SELECT 1 FROM credential_cleanup)",
            [],
            |row| row.get(0),
        )?;
        db.commit()?;
        Ok(pending)
    }

    pub(super) fn prune_sessions(&mut self) {
        self.session_values.retain(|owner, _| {
            let query = match owner.kind {
                "variable" => "SELECT 1 FROM variables WHERE workspace_id = ?1 AND id = ?2 AND secret = 1",
                "collection" => "SELECT 1 FROM collections WHERE workspace_id = ?1 AND id = ?2",
                "folder" => "SELECT 1 FROM folders f JOIN collections c ON f.collection_id = c.id WHERE c.workspace_id = ?1 AND f.id = ?2",
                "request" => return super::auth::request_slots(&self.connection, &owner.workspace, &owner.id)
                    .is_ok_and(|slots| slots.contains(&owner.slot)),
                _ => return false,
            };
            self.connection.query_row(query, params![owner.workspace, owner.id], |_| Ok(())).is_ok()
        });
    }

    pub(super) fn update_secret(
        &mut self,
        owner: SecretOwner,
        change: SecretChange,
        write_metadata: impl FnOnce(&Connection) -> StoreResult<()>,
    ) -> StoreResult<()> {
        if matches!(&change, SecretChange::Session { value } | SecretChange::Persistent { value }
            if value.len() > super::VARIABLE_VALUE_LIMIT)
        {
            return Err(StoreError::CredentialTooLarge);
        }
        let staged = if matches!(change, SecretChange::Persistent { .. }) {
            // A crash between writing to the vault and committing SQLite leaves a recoverable job.
            Some(self.stage_credential(&owner)?)
        } else {
            None
        };
        let result = (|| {
            let db = self
                .connection
                .transaction_with_behavior(TransactionBehavior::Immediate)?;
            write_metadata(&db)?;
            if !matches!(change, SecretChange::Keep) {
                owner.remove_ref(&db)?;
            }
            if let (Some(target), SecretChange::Persistent { value }) = (&staged, &change) {
                link_credential(&db, self.credentials.as_ref(), &owner, target, value)?;
            }
            db.commit()?;
            Ok(())
        })();
        if result.is_ok() {
            match change {
                SecretChange::Session { value } => {
                    self.session_values.insert(owner, value);
                }
                SecretChange::Clear | SecretChange::Persistent { .. } => {
                    self.session_values.remove(&owner);
                }
                SecretChange::Keep => {}
            }
        } else if let Some(target) = staged {
            let _ = self.connection.execute(
                "UPDATE credential_cleanup SET ready_at = 0 WHERE target = ?1",
                [target],
            );
        }
        let _ = self.cleanup_credentials();
        result
    }
}

pub(super) fn link_credential(
    db: &Connection,
    store: &dyn CredentialStore,
    owner: &SecretOwner,
    target: &str,
    value: &str,
) -> StoreResult<()> {
    store.write(target, value)?;
    db.execute(
        "INSERT INTO credential_refs VALUES (?1, ?2, ?3, ?4, ?5)",
        params![owner.workspace, owner.kind, owner.id, owner.slot, target],
    )?;
    db.execute("DELETE FROM credential_cleanup WHERE target = ?1", [target])?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use std::{
        collections::HashMap,
        sync::{
            Arc, Mutex,
            atomic::{AtomicBool, Ordering},
        },
    };

    use super::*;
    use crate::storage::{VariableInput, VariableScope};

    #[derive(Clone, Default)]
    struct Fake {
        entries: Arc<Mutex<HashMap<String, String>>>,
        locked: Arc<AtomicBool>,
    }

    impl CredentialStore for Fake {
        fn write(&self, target: &str, value: &str) -> StoreResult<()> {
            if self.locked.load(Ordering::Relaxed) {
                return Err(StoreError::CredentialUnavailable);
            }
            self.entries
                .lock()
                .unwrap()
                .insert(target.to_owned(), value.to_owned());
            Ok(())
        }

        fn read(&self, target: &str) -> StoreResult<String> {
            self.entries
                .lock()
                .unwrap()
                .get(target)
                .cloned()
                .ok_or(StoreError::CredentialMissing)
        }

        fn delete(&self, target: &str) -> StoreResult<()> {
            if self.locked.load(Ordering::Relaxed) {
                return Err(StoreError::CredentialUnavailable);
            }
            self.entries.lock().unwrap().remove(target);
            Ok(())
        }
    }

    #[test]
    fn secret_storage_is_atomic_scoped_and_retryable() {
        let directory = tempfile::tempdir().unwrap();
        let path = directory.path().join("vault.sqlite3");
        let vault = Fake::default();
        let mut store = Store::open_with_credentials(&path, Box::new(vault.clone())).unwrap();
        let workspace = store.initialize(None).unwrap().active_id;
        let input = |id| VariableInput {
            scope: VariableScope::Global,
            id,
            name: "password".into(),
            value: None,
            description: None,
            enabled: true,
            secret: true,
        };
        let state = store
            .save_variable(
                &workspace,
                input(None),
                SecretChange::Persistent {
                    value: "temporary-fixture-value".into(),
                },
            )
            .unwrap();
        let id = state.variables[0].id.clone();
        assert!(state.variables[0].persistent);
        assert!(
            !serde_json::to_string(&state)
                .unwrap()
                .contains("temporary-fixture-value")
        );
        assert_eq!(
            store.reveal_variable(&workspace, &id).unwrap(),
            "temporary-fixture-value"
        );
        drop(store);

        let mut store = Store::open_with_credentials(&path, Box::new(vault.clone())).unwrap();
        vault.locked.store(true, Ordering::Relaxed);
        assert!(matches!(
            store.save_variable(
                &workspace,
                input(Some(id.clone())),
                SecretChange::Persistent {
                    value: "failed-replacement".into()
                }
            ),
            Err(StoreError::CredentialUnavailable)
        ));
        assert_eq!(
            store.reveal_variable(&workspace, &id).unwrap(),
            "temporary-fixture-value"
        );
        assert!(
            !std::fs::read(&path)
                .unwrap()
                .windows(b"temporary-fixture-value".len())
                .any(|window| window == b"temporary-fixture-value")
        );
        store.delete_variable(&workspace, &id).unwrap();
        assert!(store.cleanup_credentials().unwrap());
        assert!(store.reveal_variable(&workspace, &id).is_err());
        vault.locked.store(false, Ordering::Relaxed);
        assert!(!store.cleanup_credentials().unwrap());
        assert!(vault.entries.lock().unwrap().is_empty());
    }
}
