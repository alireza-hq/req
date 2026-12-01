use crate::variables::{template_only, valid_template_url};
use reqwest::{Method, Url};
use std::collections::HashSet;

use super::{
    BodyFormat, RequestData, RequestField, StoreError, StoreResult, validate_id,
    workspaces::validate_execution,
};

const MAX_BODY: usize = 4 * 1024 * 1024;
const MAX_URL: usize = 16 * 1024;

pub(crate) fn sensitive_name(value: &str) -> bool {
    let normalized = value.trim().to_ascii_lowercase().replace('_', "-");
    [
        "authorization",
        "cookie",
        "password",
        "passwd",
        "secret",
        "token",
        "api-key",
        "apikey",
        "credential",
        "signature",
        "access-key",
        "session",
        "auth-key",
        "subscription-key",
        "x-functions-key",
        "csrf",
        "xsrf",
    ]
    .iter()
    .any(|key| normalized.contains(key))
        || matches!(normalized.as_str(), "key" | "auth")
}

fn scrub_fields(fields: &mut [RequestField], name: &'static str) -> StoreResult<()> {
    if fields.len() > 256 {
        return Err(StoreError::InvalidInput { field: name });
    }
    let mut identifiers = HashSet::new();
    for field in fields {
        if field.id.is_empty()
            || field.id.len() > 80
            || !identifiers.insert(field.id.clone())
            || field.name.len() > 8 * 1024
            || field.name.contains('\0')
        {
            return Err(StoreError::InvalidInput { field: name });
        }
        if field.session_only || (sensitive_name(&field.name) && !template_only(&field.value)) {
            field.session_only = true;
            field.value.clear();
        } else if field.value.len() > 64 * 1024 || field.value.contains('\0') {
            return Err(StoreError::InvalidInput { field: name });
        }
    }
    Ok(())
}

fn valid_http_url(value: &str) -> Option<Url> {
    if value.len() > MAX_URL
        || value.trim() != value
        || value.chars().any(char::is_control)
        || value.contains('\\')
        || !value
            .split_once("://")
            .is_some_and(|(_, rest)| !rest.is_empty() && !rest.starts_with(['/', '?', '#']))
    {
        return None;
    }
    let url = Url::parse(value).ok()?;
    matches!(url.scheme(), "http" | "https").then_some(url)
}

pub fn history_origin(value: &str, hide: bool) -> String {
    if hide || value.contains("{{") {
        return String::new();
    }
    valid_http_url(value)
        .map(|url| url.origin().ascii_serialization())
        .unwrap_or_default()
}

pub(crate) fn saved_url(value: &str) -> StoreResult<String> {
    if value.is_empty() {
        return Ok(String::new());
    }
    if value.contains("{{") {
        if value.len() > MAX_URL
            || value.trim() != value
            || value.chars().any(char::is_control)
            || value.contains('\\')
            || !valid_template_url(value)
        {
            return Err(StoreError::InvalidInput { field: "URL" });
        }
        let base = value.split_once('#').map_or(value, |(base, _)| base);
        let Some((path, query)) = base.split_once('?') else {
            return Ok(base.to_owned());
        };
        let pairs = query
            .split('&')
            .filter(|part| {
                let (key, value) = part.split_once('=').unwrap_or((part, ""));
                let sensitive = Url::parse(&format!("https://example.test/?{key}=x"))
                    .is_ok_and(|parsed| parsed.query_pairs().any(|(key, _)| sensitive_name(&key)));
                !sensitive || template_only(value)
            })
            .collect::<Vec<_>>()
            .join("&");
        return Ok(if pairs.is_empty() {
            path.to_owned()
        } else {
            format!("{path}?{pairs}")
        });
    }
    let mut url = valid_http_url(value).ok_or(StoreError::InvalidInput { field: "URL" })?;
    let _ = url.set_username("");
    let _ = url.set_password(None);
    url.set_fragment(None);
    if url.query_pairs().any(|(key, _)| sensitive_name(&key)) {
        let pairs: Vec<_> = url
            .query_pairs()
            .filter(|(key, _)| !sensitive_name(key))
            .map(|(key, value)| (key.into_owned(), value.into_owned()))
            .collect();
        url.set_query(None);
        if !pairs.is_empty() {
            url.query_pairs_mut().extend_pairs(pairs);
        }
    }
    Ok(url.into())
}

pub fn safe_history_method(value: &str) -> String {
    if value.len() <= 64 && Method::from_bytes(value.as_bytes()).is_ok() {
        value.to_owned()
    } else {
        "UNKNOWN".into()
    }
}

pub(super) fn sanitize(request: &mut RequestData) -> StoreResult<()> {
    validate_id(&request.id)?;
    if request.method.len() > 64 || Method::from_bytes(request.method.as_bytes()).is_err() {
        return Err(StoreError::InvalidInput {
            field: "HTTP method",
        });
    }
    let config = &mut request.configuration;
    config.auth.validate()?;
    if config.url_session_only {
        request.url.clear();
    } else {
        request.url = saved_url(&request.url)?;
    }
    if !config.keep_body || matches!(config.body.format, BodyFormat::None) {
        config.body.content.clear();
    } else if config.body.content.len() > MAX_BODY {
        return Err(StoreError::InvalidInput {
            field: "body content (4 MiB maximum)",
        });
    }
    if let Some(execution) = config.execution {
        validate_execution(execution)?;
    }
    scrub_fields(&mut config.headers, "headers")?;
    scrub_fields(&mut config.params, "query parameters")
}
