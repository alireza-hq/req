use serde::{Deserialize, Serialize};

use crate::{
    http::{Authentication, HttpError, RequestBody, RequestInput, RequestPrivacy},
    portable::{self, PortableError as E, Result, curl},
    variables::{REDACTED, template_only},
};

use super::{ExecutionContext, ExecutionScope, Store, require_workspace, sensitive_name};

const REPLACEMENT: &str = "REDACTED";

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct CurlExportOptions {
    pub shell: curl::Shell,
    pub resolved: bool,
    pub include_sensitive: bool,
    pub hide_body: bool,
}

#[derive(Serialize)]
pub struct CurlExport {
    pub command: String,
    pub redacted: bool,
}

impl Store {
    pub fn export_curl(
        &self,
        mut request: RequestInput,
        scope: &ExecutionScope,
        context: &ExecutionContext,
        options: CurlExportOptions,
    ) -> Result<CurlExport> {
        require_workspace(&self.connection, &scope.workspace_id)?;
        if options.include_sensitive && !options.resolved {
            return Err(E::ApprovalRequired);
        }
        if options.include_sensitive && request.settings.follow_redirects {
            return Err(E::SensitiveRedirect);
        }
        let (mut request, mut privacy) = if options.resolved {
            self.resolve_request_mode(request, scope, context, !options.include_sensitive)
                .map_err(|error| match error {
                    HttpError::MissingVariable
                    | HttpError::CircularVariable
                    | HttpError::InvalidVariable
                    | HttpError::VariableLimit => E::UnresolvedVariable,
                    HttpError::CredentialMissing | HttpError::CredentialUnavailable => {
                        E::CredentialUnavailable
                    }
                    _ => E::InvalidRequest,
                })?
        } else {
            if matches!(request.auth, Authentication::Inherit) {
                request.auth = self.export_auth_template(scope, context)?;
            }
            (
                request,
                RequestPrivacy {
                    url: scope.hide_url,
                    body: false,
                },
            )
        };
        privacy.body |= options.hide_body;
        let redacted =
            !options.include_sensitive && redact(&mut request, context, privacy, !options.resolved);
        Ok(CurlExport {
            command: curl::generate(request, options.shell)?,
            redacted,
        })
    }
}

fn redact(
    input: &mut RequestInput,
    context: &ExecutionContext,
    privacy: RequestPrivacy,
    templates: bool,
) -> bool {
    let mut redacted = false;
    let url = &input.url;
    let inline_sensitive = url.split_once('?').is_some_and(|(_, query)| {
        let query = query.split('#').next().unwrap_or(query);
        reqwest::Url::parse(&format!("https://example.test/?{query}")).is_ok_and(|url| {
            url.query_pairs()
                .any(|(name, value)| sensitive_name(&name) && !(templates && template_only(&value)))
        })
    });
    if privacy.url
        || inline_sensitive
        || reqwest::Url::parse(url)
            .is_ok_and(|url| !url.username().is_empty() || url.password().is_some())
    {
        input.url = "https://REDACTED.invalid/".into();
        redacted = true;
    }

    for (fields, rows) in [
        (&mut input.headers, &context.headers),
        (&mut input.params, &context.params),
    ] {
        for (index, field) in fields.iter_mut().enumerate() {
            if field.name.contains(REDACTED) {
                field.name = field.name.replace(REDACTED, REPLACEMENT);
                redacted = true;
            }
            if (sensitive_name(&field.name)
                || (templates && rows.get(index).is_some_and(|row| row.secret)))
                && !(templates && template_only(&field.value))
            {
                field.value = if field.name.eq_ignore_ascii_case("authorization") {
                    let name = field.value.split_once(' ').map(|(scheme, _)| scheme);
                    match name {
                        Some("Bearer") => "Bearer REDACTED".into(),
                        Some("Basic") => "Basic REDACTED".into(),
                        _ => REPLACEMENT.into(),
                    }
                } else {
                    REPLACEMENT.into()
                };
                redacted = true;
            } else if field.value.contains(REDACTED) {
                redacted = true;
            }
        }
    }

    match &mut input.body {
        RequestBody::Json { content } if privacy.body || portable::sensitive_body(content) => {
            *content = "\"REDACTED\"".into();
            redacted = true;
        }
        RequestBody::Text { content } if privacy.body || portable::sensitive_body(content) => {
            *content = REPLACEMENT.into();
            redacted = true;
        }
        _ => {}
    }

    let secret = match &mut input.auth {
        Authentication::Basic { username, password } => {
            if username.contains(REDACTED) {
                *username = username.replace(REDACTED, REPLACEMENT);
                redacted = true;
            }
            Some(password)
        }
        Authentication::Bearer { token } => Some(token),
        Authentication::ApiKey { name, value, .. } => {
            if name.contains(REDACTED) {
                *name = name.replace(REDACTED, REPLACEMENT);
                redacted = true;
            }
            Some(value)
        }
        _ => None,
    };
    if let Some(value) = secret
        && !(templates && crate::variables::single_template(value))
    {
        *value = REPLACEMENT.into();
        redacted = true;
    }
    redacted
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::storage::{SecretChange, VariableInput, VariableScope};

    #[test]
    fn redacted_resolved_exports_never_need_the_secret_value() {
        let temp = tempfile::tempdir().unwrap();
        let mut store = Store::open(&temp.path().join("export.sqlite3")).unwrap();
        let workspace_id = store.initialize(None).unwrap().active_id;
        store
            .save_variable(
                &workspace_id,
                VariableInput {
                    scope: VariableScope::Global,
                    id: None,
                    name: "unavailable".into(),
                    value: None,
                    description: None,
                    enabled: true,
                    secret: true,
                },
                SecretChange::Keep,
            )
            .unwrap();
        let scope = ExecutionScope {
            workspace_id,
            request_id: None,
            hide_url: false,
        };
        let req = || {
            curl::parse("curl -H 'Authorization: Bearer {{unavailable}}' --data-raw 'password=synthetic-fixture' https://example.test").unwrap().request
        };
        let export = store
            .export_curl(
                req(),
                &scope,
                &ExecutionContext::default(),
                CurlExportOptions {
                    shell: curl::Shell::Bash,
                    resolved: true,
                    include_sensitive: false,
                    hide_body: false,
                },
            )
            .unwrap();
        assert!(export.redacted);
        assert!(export.command.contains("REDACTED"));
        assert!(!export.command.contains("synthetic-fixture"));
        assert!(!export.command.contains("{{unavailable}}"));
        let export = store
            .export_curl(
                RequestInput {
                    body: RequestBody::Text {
                        content: "private memo".into(),
                    },
                    ..req()
                },
                &scope,
                &ExecutionContext::default(),
                CurlExportOptions {
                    shell: curl::Shell::Bash,
                    resolved: false,
                    include_sensitive: false,
                    hide_body: true,
                },
            )
            .unwrap();
        assert!(export.command.contains("{{unavailable}}"));
        assert!(export.command.contains("REDACTED"));
        assert!(!export.command.contains("private memo"));
    }
}
