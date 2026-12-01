use std::collections::HashMap;

use serde::{Deserialize, Serialize};

use crate::{
    http::{Authentication, Field, HttpError, RequestBody, RequestInput, RequestPrivacy},
    variables::{Binding, REDACTED, Resolver},
};

use super::{
    Destination, ExecutionScope, NodeKind, NodeRef, SavedAuth, SecretOwner, Store, StoreError,
    StoreResult, VariableScope,
    auth::profile,
    environments::check_scope,
    privacy::sensitive_name,
    require_workspace,
    tree::{ancestors, locate},
};

#[derive(Default, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ExecutionContext {
    pub environment_id: Option<String>,
    #[serde(default)]
    pub use_active_environment: bool,
    pub collection_id: Option<String>,
    #[serde(default)]
    pub params: Vec<RowContext>,
    #[serde(default)]
    pub headers: Vec<RowContext>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct RowContext {
    pub id: String,
    pub secret: bool,
    #[serde(default)]
    pub missing: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AuthOrigin {
    pub name: String,
    pub kind: NodeKind,
    pub mode: &'static str,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RequestPreview {
    pub url: Option<String>,
    pub error: Option<HttpError>,
    pub auth: Option<AuthOrigin>,
    pub slots: Vec<String>,
}

impl Store {
    fn selected_environment(
        &self,
        workspace: &str,
        context: &ExecutionContext,
    ) -> StoreResult<Option<String>> {
        if context.use_active_environment {
            use rusqlite::OptionalExtension;
            Ok(self
                .connection
                .query_row(
                    "SELECT environment_id FROM active_environments WHERE workspace_id = ?1",
                    [workspace],
                    |row| row.get(0),
                )
                .optional()?)
        } else {
            Ok(context.environment_id.clone())
        }
    }

    fn destination(
        &self,
        scope: &ExecutionScope,
        context: &ExecutionContext,
    ) -> StoreResult<Option<Destination>> {
        require_workspace(&self.connection, &scope.workspace_id)?;
        if let Some(id) = &scope.request_id {
            return Ok(locate(
                &self.connection,
                &scope.workspace_id,
                &NodeRef {
                    kind: NodeKind::Request,
                    id: id.clone(),
                },
            )?
            .parent);
        }
        let Some(id) = &context.collection_id else {
            return Ok(None);
        };
        check_scope(
            &self.connection,
            &scope.workspace_id,
            &VariableScope::Collection { id: id.clone() },
        )?;
        Ok(Some(Destination {
            collection_id: id.clone(),
            folder_id: None,
        }))
    }

    fn bindings(
        &self,
        workspace: &str,
        environment: Option<&str>,
        destination: Option<&Destination>,
    ) -> StoreResult<HashMap<String, Binding>> {
        if let Some(id) = environment {
            check_scope(
                &self.connection,
                workspace,
                &VariableScope::Environment { id: id.into() },
            )?;
        }
        let mut ordered = Vec::new();
        for variable in super::environments::variables(&self.connection, workspace)? {
            if !variable.enabled {
                continue;
            }
            let precedence = match &variable.scope {
                VariableScope::Global => 0,
                VariableScope::Collection { id }
                    if destination.is_some_and(|target| target.collection_id == *id) =>
                {
                    1
                }
                VariableScope::Environment { id } if Some(id.as_str()) == environment => 2,
                _ => continue,
            };
            ordered.push((precedence, variable));
        }
        ordered.sort_by_key(|(precedence, _)| *precedence);
        Ok(ordered
            .into_iter()
            .map(|(_, variable)| {
                let value = if variable.secret {
                    Binding::Secret(variable.id)
                } else {
                    Binding::Plain(variable.value.unwrap_or_default())
                };
                (variable.name, value)
            })
            .collect())
    }

    fn inherited(
        &self,
        workspace: &str,
        destination: Option<&Destination>,
    ) -> StoreResult<Option<(NodeRef, SavedAuth)>> {
        let Some(destination) = destination else {
            return Ok(None);
        };
        let db = &self.connection;
        let parents = ancestors(db, workspace, destination)?
            .into_iter()
            .map(|id| NodeRef {
                kind: NodeKind::Folder,
                id,
            })
            .chain(std::iter::once(NodeRef {
                kind: NodeKind::Collection,
                id: destination.collection_id.clone(),
            }));
        for node in parents {
            let auth = profile(db, &node)?;
            if !matches!(auth, SavedAuth::Inherit) {
                return Ok(Some((node, auth)));
            }
        }
        Ok(None)
    }

    pub fn request_preview(
        &self,
        scope: &ExecutionScope,
        context: &ExecutionContext,
        url: &str,
    ) -> StoreResult<RequestPreview> {
        let workspace = &scope.workspace_id;
        let destination = self.destination(scope, context)?;
        let bindings = self.bindings(
            workspace,
            self.selected_environment(workspace, context)?.as_deref(),
            destination.as_ref(),
        )?;
        let auth = self
            .inherited(workspace, destination.as_ref())?
            .map(|(node, auth)| {
                let name = locate(&self.connection, workspace, &node)?.name;
                let mode = match auth {
                    SavedAuth::Inherit | SavedAuth::None => "none",
                    SavedAuth::Basic { .. } => "basic",
                    SavedAuth::Bearer { .. } => "bearer",
                    SavedAuth::ApiKey { .. } => "api_key",
                };
                Ok::<_, StoreError>(AuthOrigin {
                    name,
                    kind: node.kind,
                    mode,
                })
            })
            .transpose()?;
        let slots = scope
            .request_id
            .as_deref()
            .map(|id| self.request_secret_slots(workspace, id))
            .transpose()?
            .unwrap_or_default();
        let mut resolver = Resolver::new(bindings, |_: &str| Err(HttpError::Native), true);
        let (url, error) = if scope.hide_url || url.is_empty() {
            (scope.hide_url.then(|| REDACTED.into()), None)
        } else {
            match resolver.expand(url) {
                Ok(expanded) if expanded.secret => (Some(REDACTED.into()), None),
                Ok(expanded) => (redacted_preview(&expanded.text), None),
                Err(error) => (None, Some(error)),
            }
        };
        Ok(RequestPreview {
            url,
            error,
            auth,
            slots,
        })
    }

    pub fn resolve_request(
        &self,
        input: RequestInput,
        scope: &ExecutionScope,
        context: &ExecutionContext,
    ) -> Result<(RequestInput, RequestPrivacy), HttpError> {
        self.resolve_request_mode(input, scope, context, false)
    }

    pub(super) fn resolve_request_mode(
        &self,
        mut input: RequestInput,
        scope: &ExecutionScope,
        context: &ExecutionContext,
        redact: bool,
    ) -> Result<(RequestInput, RequestPrivacy), HttpError> {
        let workspace = &scope.workspace_id;
        let destination = self.destination(scope, context).map_err(prepare_error)?;
        let bindings = self
            .bindings(
                workspace,
                self.selected_environment(workspace, context)
                    .map_err(prepare_error)?
                    .as_deref(),
                destination.as_ref(),
            )
            .map_err(prepare_error)?;
        let mut resolver = Resolver::new(
            bindings,
            |id: &str| {
                self.read_secret(&SecretOwner::new(workspace, "variable", id, "value"))
                    .map_err(prepare_error)
            },
            redact,
        );
        let read = |owner: &SecretOwner| {
            if redact {
                Ok(REDACTED.into())
            } else {
                self.read_secret(owner).map_err(prepare_error)
            }
        };
        let slots = scope
            .request_id
            .as_deref()
            .map(|id| self.request_secret_slots(workspace, id))
            .transpose()
            .map_err(prepare_error)?
            .unwrap_or_default();
        let configured = |slot: &str| -> Result<Option<String>, HttpError> {
            if let Some(id) = &scope.request_id
                && slots.iter().any(|entry| entry == slot)
            {
                return read(&SecretOwner::new(workspace, "request", id, slot)).map(Some);
            }
            Ok(None)
        };
        let url = if input.url.is_empty()
            && let Some(text) = configured("url")?
        {
            crate::variables::Expanded { text, secret: true }
        } else {
            resolver.expand(&input.url)?
        };
        input.url = url.text;
        let mut privacy = RequestPrivacy {
            url: scope.hide_url || url.secret || url_has_sensitive_query(&input.url),
            body: false,
        };

        for (prefix, fields, context_rows) in [
            ("param", &mut input.params, &context.params),
            ("header", &mut input.headers, &context.headers),
        ] {
            if (!context_rows.is_empty() && context_rows.len() != fields.len())
                || fields.len() > 256
            {
                return Err(HttpError::Native);
            }
            for (index, Field { name, value }) in std::mem::take(fields).into_iter().enumerate() {
                let context_row = context_rows.get(index);
                let slot = context_row.map(|row| format!("{prefix}:{}", row.id));
                let explicit = slot.as_ref().is_some_and(|slot| slots.contains(slot));
                if context_row.is_some_and(|row| row.missing) && !explicit {
                    continue;
                }
                let expanded_value = if redact && context_row.is_some_and(|row| row.secret) {
                    crate::variables::Expanded {
                        text: REDACTED.into(),
                        secret: true,
                    }
                } else if value.is_empty()
                    && let (Some(request), Some(slot)) = (&scope.request_id, slot)
                    && explicit
                {
                    let text = read(&SecretOwner::new(workspace, "request", request, &slot))?;
                    crate::variables::Expanded { text, secret: true }
                } else {
                    resolver.expand(&value)?
                };
                let expanded_name = resolver.expand(&name)?;
                if prefix == "param" {
                    privacy.url |= expanded_name.secret
                        || expanded_value.secret
                        || explicit
                        || sensitive_name(&expanded_name.text)
                        || context_row.is_some_and(|row| row.secret);
                }
                fields.push(Field {
                    name: expanded_name.text,
                    value: expanded_value.text,
                });
            }
        }
        if let RequestBody::Json { content } | RequestBody::Text { content } = &mut input.body {
            let expanded = if content.is_empty()
                && let Some(text) = configured("body")?
            {
                crate::variables::Expanded { text, secret: true }
            } else {
                resolver.expand(content)?
            };
            *content = expanded.text;
            privacy.body = expanded.secret;
        }
        let mut auth_owner = scope.request_id.as_ref().map(|id| NodeRef {
            kind: NodeKind::Request,
            id: id.clone(),
        });
        if matches!(input.auth, Authentication::Inherit) {
            if let Some((node, saved)) = self
                .inherited(workspace, destination.as_ref())
                .map_err(prepare_error)?
            {
                input.auth = auth_input(saved);
                auth_owner = Some(node);
            } else {
                input.auth = Authentication::None;
                auth_owner = None;
            }
        }
        let (slot, secret) = match &mut input.auth {
            Authentication::Basic { username, password } => {
                *username = resolver.expand(username)?.text;
                ("basic_password", Some(password))
            }
            Authentication::Bearer { token } => ("bearer_token", Some(token)),
            Authentication::ApiKey { name, value, .. } => {
                *name = resolver.expand(name)?.text;
                ("api_key", Some(value))
            }
            _ => ("", None),
        };
        if let Some(secret) = secret {
            if secret.is_empty()
                && let Some(owner) = auth_owner
                && (owner.kind != NodeKind::Request || slots.iter().any(|entry| entry == slot))
            {
                *secret = read(&SecretOwner::new(
                    workspace,
                    owner.kind.label(),
                    &owner.id,
                    slot,
                ))?;
                return Ok((input, privacy));
            }
            if secret.is_empty() && !matches!(slot, "basic_password") {
                if !redact {
                    return Err(HttpError::CredentialMissing);
                }
                *secret = REDACTED.into();
            }
            *secret = resolver.expand(secret)?.text;
        }
        Ok((input, privacy))
    }

    pub(super) fn export_auth_template(
        &self,
        scope: &ExecutionScope,
        context: &ExecutionContext,
    ) -> StoreResult<Authentication> {
        let destination = self.destination(scope, context)?;
        Ok(self
            .inherited(&scope.workspace_id, destination.as_ref())?
            .map_or(Authentication::None, |(_, auth)| auth_input(auth)))
    }
}

fn auth_input(auth: SavedAuth) -> Authentication {
    match auth {
        SavedAuth::Inherit | SavedAuth::None => Authentication::None,
        SavedAuth::Basic { username, template } => Authentication::Basic {
            username,
            password: template.unwrap_or_default(),
        },
        SavedAuth::Bearer { template } => Authentication::Bearer {
            token: template.unwrap_or_default(),
        },
        SavedAuth::ApiKey {
            name,
            placement,
            template,
        } => Authentication::ApiKey {
            name,
            placement,
            value: template.unwrap_or_default(),
        },
    }
}

fn url_has_sensitive_query(value: &str) -> bool {
    reqwest::Url::parse(value)
        .is_ok_and(|url| url.query_pairs().any(|(key, _)| sensitive_name(&key)))
}

fn redacted_preview(value: &str) -> Option<String> {
    let mut url = reqwest::Url::parse(value).ok()?;
    if !matches!(url.scheme(), "http" | "https") {
        return None;
    }
    if !url.username().is_empty() || url.password().is_some() || url_has_sensitive_query(value) {
        return Some(REDACTED.into());
    }
    url.set_fragment(None);
    Some(url.into())
}

fn prepare_error(error: StoreError) -> HttpError {
    match error {
        StoreError::CredentialMissing => HttpError::CredentialMissing,
        StoreError::CredentialUnavailable | StoreError::CredentialTooLarge => {
            HttpError::CredentialUnavailable
        }
        _ => HttpError::Native,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{
        http::{ExecutionSettings, KeyPlacement},
        storage::{EnvironmentChange, SecretChange, VariableInput},
    };

    fn setup() -> (tempfile::TempDir, Store, ExecutionScope, NodeRef, NodeRef) {
        let directory = tempfile::tempdir().unwrap();
        let mut store = Store::open(&directory.path().join("context.sqlite3")).unwrap();
        let data = store.initialize(None).unwrap();
        let collection = NodeRef {
            kind: NodeKind::Collection,
            id: data.tree.collections[0].id.clone(),
        };
        let folder = NodeRef {
            kind: NodeKind::Folder,
            id: data.tree.folders[0].entry.id.clone(),
        };
        let request = data
            .tree
            .requests
            .iter()
            .find(|item| item.destination.folder_id.as_deref() == Some(&folder.id))
            .unwrap();
        let scope = ExecutionScope {
            workspace_id: data.active_id,
            request_id: Some(request.entry.id.clone()),
            hide_url: false,
        };
        (directory, store, scope, collection, folder)
    }

    fn variable(
        store: &mut Store,
        workspace: &str,
        scope: VariableScope,
        name: &str,
        value: &str,
        enabled: bool,
    ) {
        store
            .save_variable(
                workspace,
                VariableInput {
                    scope,
                    id: None,
                    name: name.into(),
                    value: Some(value.into()),
                    description: None,
                    enabled,
                    secret: false,
                },
                SecretChange::Keep,
            )
            .unwrap();
    }

    fn input(auth: Authentication, body: RequestBody) -> RequestInput {
        RequestInput {
            method: "POST".into(),
            url: "https://{{host}}/items".into(),
            params: vec![Field {
                name: "{{param_name}}".into(),
                value: "{{value}}".into(),
            }],
            headers: vec![Field {
                name: "x-{{param_name}}".into(),
                value: "{{value}}".into(),
            }],
            body,
            auth,
            settings: ExecutionSettings {
                timeout_ms: 1000,
                follow_redirects: true,
                max_redirects: 3,
            },
        }
    }

    #[test]
    fn captures_scope_precedence_and_substitutes_every_request_field() {
        let (_directory, mut store, scope, collection, _) = setup();
        let workspace = &scope.workspace_id;
        variable(
            &mut store,
            workspace,
            VariableScope::Global,
            "param_name",
            "release",
            true,
        );
        variable(
            &mut store,
            workspace,
            VariableScope::Global,
            "host",
            "global.example",
            true,
        );
        variable(
            &mut store,
            workspace,
            VariableScope::Global,
            "value",
            "{{host}}",
            true,
        );
        variable(
            &mut store,
            workspace,
            VariableScope::Collection { id: collection.id },
            "host",
            "collection.example",
            true,
        );
        let mut contexts = Vec::new();
        for (name, host, enabled) in [
            ("Dev", "dev.example", true),
            ("Stage", "stage.example", true),
            ("Off", "off.example", false),
        ] {
            let state = store
                .change_environment(workspace, EnvironmentChange::Create { name: name.into() })
                .unwrap();
            let id = state.environments.last().unwrap().id.clone();
            variable(
                &mut store,
                workspace,
                VariableScope::Environment { id: id.clone() },
                "host",
                host,
                enabled,
            );
            contexts.push(ExecutionContext {
                environment_id: Some(id),
                ..Default::default()
            });
        }
        let (first, _) = store
            .resolve_request(
                input(
                    Authentication::None,
                    RequestBody::Json {
                        content: "{\"host\":\"{{value}}\"}".into(),
                    },
                ),
                &scope,
                &contexts[0],
            )
            .unwrap();
        let (second, _) = store
            .resolve_request(
                input(
                    Authentication::None,
                    RequestBody::Text {
                        content: "{{value}}".into(),
                    },
                ),
                &scope,
                &contexts[1],
            )
            .unwrap();
        assert_eq!(first.url, "https://dev.example/items");
        assert_eq!(first.params[0].name, "release");
        assert_eq!(first.params[0].value, "dev.example");
        assert_eq!(first.headers[0].name, "x-release");
        assert_eq!(first.headers[0].value, "dev.example");
        assert!(
            matches!(first.body, RequestBody::Json { content } if content == "{\"host\":\"dev.example\"}")
        );
        assert_eq!(second.url, "https://stage.example/items");
        assert!(matches!(second.body, RequestBody::Text { content } if content == "stage.example"));
        let mut missing = input(Authentication::None, RequestBody::None);
        missing.url = "https://{{disabled_or_missing}}/".into();
        assert!(matches!(
            store.resolve_request(missing, &scope, &contexts[2]),
            Err(HttpError::MissingVariable)
        ));
        let (disabled, _) = store
            .resolve_request(
                input(Authentication::None, RequestBody::None),
                &scope,
                &contexts[2],
            )
            .unwrap();
        assert_eq!(disabled.url, "https://collection.example/items");
    }

    #[test]
    fn resolves_nearest_auth_and_preserves_a_secret_free_preview() {
        let (_directory, mut store, scope, collection, folder) = setup();
        let workspace = &scope.workspace_id;
        let context = ExecutionContext::default();
        variable(
            &mut store,
            workspace,
            VariableScope::Global,
            "param_name",
            "release",
            true,
        );
        variable(
            &mut store,
            workspace,
            VariableScope::Global,
            "value",
            "unused",
            true,
        );
        store
            .save_variable(
                workspace,
                VariableInput {
                    scope: VariableScope::Global,
                    id: None,
                    name: "host".into(),
                    value: None,
                    description: None,
                    enabled: true,
                    secret: true,
                },
                SecretChange::Session {
                    value: "private.example".into(),
                },
            )
            .unwrap();
        store
            .save_auth_profile(
                workspace,
                &collection,
                SavedAuth::ApiKey {
                    name: "x-key".into(),
                    placement: KeyPlacement::Header,
                    template: None,
                },
                SecretChange::Session {
                    value: "fixture-auth-value".into(),
                },
            )
            .unwrap();

        let preview = store
            .request_preview(&scope, &context, "https://{{host}}/items")
            .unwrap();
        assert_eq!(preview.url.as_deref(), Some(REDACTED));
        assert_eq!(preview.auth.unwrap().kind, NodeKind::Collection);
        let (resolved, privacy) = store
            .resolve_request(
                input(Authentication::Inherit, RequestBody::None),
                &scope,
                &context,
            )
            .unwrap();
        assert!(privacy.url);
        assert!(
            matches!(resolved.auth, Authentication::ApiKey { value, .. } if value == "fixture-auth-value")
        );
        assert!(super::super::history_origin("https://{{host}}/items", false).is_empty());

        store
            .save_auth_profile(workspace, &folder, SavedAuth::None, SecretChange::Keep)
            .unwrap();
        let (resolved, _) = store
            .resolve_request(
                input(Authentication::Inherit, RequestBody::None),
                &scope,
                &context,
            )
            .unwrap();
        assert!(matches!(resolved.auth, Authentication::None));
        let (resolved, _) = store
            .resolve_request(
                input(
                    Authentication::Bearer {
                        token: "explicit".into(),
                    },
                    RequestBody::None,
                ),
                &scope,
                &context,
            )
            .unwrap();
        assert!(matches!(resolved.auth, Authentication::Bearer { token } if token == "explicit"));
    }

    #[test]
    fn only_a_saved_private_field_can_use_a_scoped_credential_slot() {
        use crate::storage::{BodyFormat, RequestSecret, TreeChange, WorkspaceChange};

        let (_directory, mut store, scope, _, _) = setup();
        let workspace = &scope.workspace_id;
        let id = scope.request_id.as_deref().unwrap();
        let mut saved = store.load_request(workspace, id).unwrap();
        saved.configuration.url_session_only = true;
        saved.configuration.body.format = BodyFormat::Text;
        saved.configuration.keep_body = false;
        store
            .change_tree(
                workspace,
                TreeChange::SaveRequest {
                    request: Box::new(saved),
                    destination: None,
                },
            )
            .unwrap();
        store
            .save_request_secret(
                workspace,
                id,
                RequestSecret::Url,
                SecretChange::Session {
                    value: "https://private.example/path".into(),
                },
            )
            .unwrap();
        store
            .save_request_secret(
                workspace,
                id,
                RequestSecret::Body,
                SecretChange::Session {
                    value: "private-body".into(),
                },
            )
            .unwrap();
        let other = store
            .change_workspace(WorkspaceChange::Create {
                name: "Other".into(),
                description: None,
            })
            .unwrap();
        let other = &other
            .workspaces
            .iter()
            .find(|row| row.id != *workspace)
            .unwrap()
            .id;
        assert!(
            store
                .save_request_secret(other, id, RequestSecret::Url, SecretChange::Clear)
                .is_err()
        );
        let mut draft = input(
            Authentication::None,
            RequestBody::Text {
                content: String::new(),
            },
        );
        draft.url.clear();
        draft.params.clear();
        draft.headers.clear();
        let (resolved, privacy) = store
            .resolve_request(draft, &scope, &ExecutionContext::default())
            .unwrap();
        assert_eq!(resolved.url, "https://private.example/path");
        assert!(
            matches!(resolved.body, RequestBody::Text { content } if content == "private-body")
        );
        assert!(privacy.url && privacy.body);
        assert!(store.load_request(workspace, id).unwrap().url.is_empty());
    }
}
