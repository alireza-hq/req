use rusqlite::{Connection, OptionalExtension, params};
use serde::{Deserialize, Serialize};

use super::{
    NodeKind, NodeRef, RequestConfiguration, SavedAuth, SecretChange, SecretOwner, Store,
    StoreError, StoreResult, tree::locate,
};

impl NodeKind {
    pub(super) fn label(self) -> &'static str {
        match self {
            Self::Collection => "collection",
            Self::Folder => "folder",
            Self::Request => "request",
        }
    }
}

impl SavedAuth {
    pub(super) fn credential_slot(&self) -> Option<&'static str> {
        match self {
            Self::Basic { template: None, .. } => Some("basic_password"),
            Self::Bearer { template: None } => Some("bearer_token"),
            Self::ApiKey { template: None, .. } => Some("api_key"),
            _ => None,
        }
    }

    pub(crate) fn validate(&self) -> StoreResult<()> {
        let valid_text = |text: &str| text.len() <= 4096 && !text.chars().any(char::is_control);
        let (valid, template) = match self {
            Self::Basic { username, template } => (valid_text(username), template),
            Self::Bearer { template } => (true, template),
            Self::ApiKey { name, template, .. } => (valid_text(name), template),
            Self::Inherit | Self::None => return Ok(()),
        };
        if !valid
            || template
                .as_deref()
                .is_some_and(|value| !crate::variables::single_template(value))
        {
            return Err(StoreError::InvalidInput {
                field: "authentication",
            });
        }
        Ok(())
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AuthProfile {
    pub auth: SavedAuth,
    pub persistent: bool,
    pub has_value: bool,
}

#[derive(Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case", deny_unknown_fields)]
pub enum RequestSecret {
    Auth { mode: String },
    Parameter { id: String },
    Header { id: String },
    Url,
    Body,
}

pub(super) fn acceptable_slots(config: &RequestConfiguration) -> Vec<String> {
    let mut entries: Vec<_> = config
        .auth
        .credential_slot()
        .into_iter()
        .map(str::to_owned)
        .collect();
    if config.url_session_only {
        entries.push("url".into());
    }
    if !config.keep_body && !matches!(config.body.format, super::BodyFormat::None) {
        entries.push("body".into());
    }
    for (prefix, values) in [("param", &config.params), ("header", &config.headers)] {
        entries.extend(
            values
                .iter()
                .filter(|row| row.session_only)
                .map(|row| format!("{prefix}:{}", row.id)),
        );
    }
    entries
}

pub(super) fn request_slots(
    db: &Connection,
    workspace: &str,
    request: &str,
) -> StoreResult<Vec<String>> {
    let payload: String = db.query_row(
        "SELECT r.configuration FROM requests r JOIN collections c ON r.collection_id = c.id
         WHERE c.workspace_id = ?1 AND r.id = ?2",
        params![workspace, request],
        |row| row.get(0),
    )?;
    let configuration = serde_json::from_str(&payload).map_err(|_| StoreError::Storage)?;
    Ok(acceptable_slots(&configuration))
}

pub(super) fn prune_request_refs(
    db: &Connection,
    workspace: &str,
    request: &str,
    config: &RequestConfiguration,
) -> StoreResult<()> {
    let slots = acceptable_slots(config);
    let mut query = db.prepare("SELECT slot FROM credential_refs WHERE workspace_id = ?1 AND kind = 'request' AND owner_id = ?2")?;
    for slot in query.query_map(params![workspace, request], |row| row.get::<_, String>(0))? {
        let slot = slot?;
        if !slots.contains(&slot) {
            SecretOwner::new(workspace, "request", request, &slot).remove_ref(db)?;
        }
    }
    Ok(())
}

pub(super) fn clone_profile(db: &Connection, node: &NodeRef, new_id: &str) -> StoreResult<()> {
    db.execute("INSERT INTO auth_profiles SELECT kind, ?1, configuration FROM auth_profiles WHERE kind = ?2 AND owner_id = ?3",
        params![new_id, node.kind.label(), node.id])?;
    Ok(())
}

pub(super) fn profile(db: &Connection, node: &NodeRef) -> StoreResult<SavedAuth> {
    let data: Option<String> = db
        .query_row(
            "SELECT configuration FROM auth_profiles WHERE kind = ?1 AND owner_id = ?2",
            params![node.kind.label(), node.id],
            |row| row.get(0),
        )
        .optional()?;
    data.map_or(Ok(SavedAuth::Inherit), |value| {
        serde_json::from_str(&value).map_err(|_| StoreError::Storage)
    })
}

impl Store {
    pub(super) fn request_secret_slots(
        &self,
        workspace: &str,
        id: &str,
    ) -> StoreResult<Vec<String>> {
        let config = self.load_request(workspace, id)?.configuration;
        acceptable_slots(&config)
            .into_iter()
            .filter_map(|slot| {
                let owner = SecretOwner::new(workspace, "request", id, &slot);
                match owner.target(&self.connection) {
                    Ok(target) if target.is_some() || self.session_values.contains_key(&owner) => {
                        Some(Ok(slot))
                    }
                    Ok(_) => None,
                    Err(error) => Some(Err(error)),
                }
            })
            .collect()
    }

    pub fn auth_profile(&self, workspace: &str, node: &NodeRef) -> StoreResult<AuthProfile> {
        if node.kind == NodeKind::Request {
            return Err(StoreError::InvalidInput {
                field: "authentication",
            });
        }
        locate(&self.connection, workspace, node)?;
        let auth = profile(&self.connection, node)?;
        let (persistent, has_value) = if let Some(slot) = auth.credential_slot() {
            let owner = SecretOwner::new(workspace, node.kind.label(), &node.id, slot);
            let persistent = owner.target(&self.connection)?.is_some();
            (
                persistent,
                persistent || self.session_values.contains_key(&owner),
            )
        } else {
            (false, false)
        };
        Ok(AuthProfile {
            auth,
            persistent,
            has_value,
        })
    }

    pub fn save_auth_profile(
        &mut self,
        workspace: &str,
        node: &NodeRef,
        auth: SavedAuth,
        secret: SecretChange,
    ) -> StoreResult<AuthProfile> {
        self.auth_profile(workspace, node)?;
        auth.validate()?;
        let slot = auth.credential_slot().unwrap_or("");
        if slot.is_empty()
            && matches!(
                secret,
                SecretChange::Session { .. } | SecretChange::Persistent { .. }
            )
        {
            return Err(StoreError::InvalidInput {
                field: "authentication",
            });
        }
        let kind = node.kind.label();
        let owner = SecretOwner::new(workspace, kind, &node.id, slot);
        let data = serde_json::to_string(&auth).map_err(|_| StoreError::Storage)?;
        self.update_secret(owner.clone(), secret, |db| {
            locate(db, workspace, node)?;
            db.execute("INSERT INTO auth_profiles VALUES (?1, ?2, ?3) ON CONFLICT(kind, owner_id) DO UPDATE SET configuration = excluded.configuration",
                params![kind, node.id, data])?;
            db.execute("DELETE FROM credential_refs WHERE workspace_id = ?1 AND kind = ?2 AND owner_id = ?3 AND slot <> ?4",
                params![workspace, kind, node.id, slot])?;
            Ok(())
        })?;
        self.session_values.retain(|key, _| {
            !(key.workspace == workspace && key.kind == kind && key.id == node.id) || key == &owner
        });
        self.auth_profile(workspace, node)
    }

    pub fn save_request_secret(
        &mut self,
        workspace: &str,
        request: &str,
        field: RequestSecret,
        change: SecretChange,
    ) -> StoreResult<Vec<String>> {
        let configuration = self.load_request(workspace, request)?.configuration;
        let slot = match field {
            RequestSecret::Auth { mode } => {
                if configuration.auth.credential_slot() != Some(mode.as_str()) {
                    return Err(StoreError::InvalidInput {
                        field: "authentication",
                    });
                }
                mode
            }
            RequestSecret::Parameter { id } => format!("param:{id}"),
            RequestSecret::Header { id } => format!("header:{id}"),
            RequestSecret::Url => "url".into(),
            RequestSecret::Body => "body".into(),
        };
        if !acceptable_slots(&configuration).contains(&slot) {
            return Err(StoreError::InvalidInput {
                field: "credential field",
            });
        }
        let owner = SecretOwner::new(workspace, "request", request, &slot);
        self.update_secret(owner, change, |db| {
            if !request_slots(db, workspace, request)?.contains(&slot) {
                return Err(StoreError::InvalidInput {
                    field: "credential field",
                });
            }
            Ok(())
        })?;
        self.request_secret_slots(workspace, request)
    }
}
