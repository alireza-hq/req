use serde_json::{Value, json};

use super::{
    Collection, Environment, Format, Item, Metadata, Parsed, Payload, PortableError as E, Request,
    Result, Row, Variable, Warnings, model::MAX_DEPTH,
};
use crate::{
    http::{Field, KeyPlacement},
    storage::{BodyFormat, SavedAuth, SavedBody, sensitive_name},
    variables::{single_template, template_only},
};

const SCHEMA: &str = "https://schema.getpostman.com/json/collection/v2.1.0/collection.json";

fn text(value: &Value, key: &str) -> Option<String> {
    value.get(key).and_then(Value::as_str).map(str::to_owned)
}

fn note(value: &Value) -> Option<String> {
    text(value, "description").or_else(|| {
        value
            .get("description")
            .and_then(|value| text(value, "content"))
    })
}

fn scalar(value: &Value) -> Option<String> {
    match value {
        Value::String(value) => Some(value.clone()),
        Value::Number(_) | Value::Bool(_) => Some(value.to_string()),
        Value::Null => Some(String::new()),
        _ => None,
    }
}

fn list<'a>(value: &'a Value, key: &str) -> Result<&'a [Value]> {
    match value.get(key) {
        None | Some(Value::Null) => Ok(&[]),
        Some(value) => value
            .as_array()
            .map(Vec::as_slice)
            .ok_or(E::InvalidDocument),
    }
}

fn noteworthy(value: &Value, key: &str) -> bool {
    value.get(key).is_some_and(|entry| match entry {
        Value::Null => false,
        Value::Array(values) => !values.is_empty(),
        Value::Object(values) => !values.is_empty(),
        Value::Bool(value) => *value,
        Value::String(value) => !value.is_empty(),
        _ => true,
    })
}

fn features(value: &Value, warnings: &mut Warnings) {
    for (field, warning) in [
        ("event", "postman_scripts"),
        ("response", "postman_examples"),
        ("protocolProfileBehavior", "postman_protocol"),
        ("certificate", "postman_protocol"),
        ("proxy", "postman_protocol"),
    ] {
        if noteworthy(value, field) {
            warnings.insert(warning);
        }
    }
}

fn read_auth(value: Option<&Value>, warnings: &mut Warnings) -> (SavedAuth, Option<String>) {
    let Some(value) = value.filter(|value| !value.is_null()) else {
        return (SavedAuth::Inherit, None);
    };
    let Some(kind) = value.get("type").and_then(Value::as_str) else {
        warnings.insert("postman_unsupported_auth");
        return (SavedAuth::None, None);
    };
    let fields = value.get(kind).unwrap_or(&Value::Null);
    let field = |key: &str| {
        fields
            .get(key)
            .and_then(scalar)
            .or_else(|| {
                fields
                    .as_array()?
                    .iter()
                    .find(|attribute| attribute.get("key").and_then(Value::as_str) == Some(key))?
                    .get("value")
                    .and_then(scalar)
            })
            .unwrap_or_default()
    };
    let mut secret = None;
    let mut save_secret = |key: &str| {
        let value = field(key);
        if value.is_empty() {
            return None;
        }
        if single_template(&value) {
            return Some(value);
        }
        warnings.insert("classified_values_session");
        secret = Some(value);
        None
    };
    let auth = match kind {
        "noauth" => SavedAuth::None,
        "basic" => SavedAuth::Basic {
            username: field("username"),
            template: save_secret("password"),
        },
        "bearer" => SavedAuth::Bearer {
            template: save_secret("token"),
        },
        "apikey" if matches!(field("in").as_str(), "" | "header" | "query") => SavedAuth::ApiKey {
            name: field("key"),
            placement: if field("in") == "query" {
                KeyPlacement::Query
            } else {
                KeyPlacement::Header
            },
            template: save_secret("value"),
        },
        _ => {
            warnings.insert("postman_unsupported_auth");
            SavedAuth::None
        }
    };
    (auth, secret)
}

fn read_variables(values: &[Value], warnings: &mut Warnings) -> Result<Vec<Variable>> {
    values
        .iter()
        .map(|value| {
            let name = text(value, "key")
                .or_else(|| text(value, "id"))
                .ok_or(E::InvalidDocument)?;
            let contents = value
                .get("value")
                .map(scalar)
                .unwrap_or_else(|| Some(String::new()))
                .ok_or(E::InvalidDocument)?;
            let secret = sensitive_name(&name)
                || value.get("type").and_then(Value::as_str) == Some("secret");
            if secret && !contents.is_empty() {
                warnings.insert("classified_values_session");
            }
            Ok(Variable {
                name,
                enabled: value
                    .get("enabled")
                    .and_then(Value::as_bool)
                    .unwrap_or(true)
                    && value.get("disabled").and_then(Value::as_bool) != Some(true),
                value: (!secret).then(|| contents.clone()),
                session_value: (secret && !contents.is_empty()).then_some(contents),
                description: note(value),
                secret,
            })
        })
        .collect()
}

fn row(name: String, value: String, enabled: bool, warnings: &mut Warnings) -> Row {
    let private = sensitive_name(&name) && !template_only(&value);
    if private && !value.is_empty() {
        warnings.insert("classified_values_session");
    }
    Row {
        name,
        enabled,
        private,
        session_value: (private && !value.is_empty()).then(|| value.clone()),
        value: if private { String::new() } else { value },
    }
}

fn read_rows(values: &[Value], warnings: &mut Warnings) -> Result<Vec<Row>> {
    values
        .iter()
        .map(|field| {
            let key = text(field, "key").ok_or(E::InvalidDocument)?;
            let value = field
                .get("value")
                .map(scalar)
                .unwrap_or_else(|| Some(String::new()))
                .ok_or(E::InvalidDocument)?;
            Ok(row(
                key,
                value,
                field.get("disabled").and_then(Value::as_bool) != Some(true),
                warnings,
            ))
        })
        .collect()
}

pub(super) fn split_query(value: &str) -> (String, Vec<Field>) {
    let base = value.split_once('#').map_or(value, |(base, _)| base);
    let Some((base, query)) = base.split_once('?') else {
        return (base.into(), Vec::new());
    };
    let query = reqwest::Url::parse(&format!("https://example.test/?{query}")).map_or_else(
        |_| Vec::new(),
        |url| {
            url.query_pairs()
                .map(|(name, value)| Field {
                    name: name.into_owned(),
                    value: value.into_owned(),
                })
                .collect()
        },
    );
    (base.into(), query)
}

fn read_url(value: &Value, warnings: &mut Warnings) -> Result<(String, Vec<Row>)> {
    let literal = if let Some(raw) = value.as_str() {
        raw.to_owned()
    } else if let Some(raw) = text(value, "raw") {
        raw
    } else if value.is_object() {
        let joined = |key: &str, separator: &str| -> Result<String> {
            if let Some(value) = text(value, key) {
                return Ok(value);
            }
            list(value, key)?
                .iter()
                .map(|part| part.as_str().ok_or(E::InvalidDocument))
                .collect::<Result<Vec<_>>>()
                .map(|parts| parts.join(separator))
        };
        let host = joined("host", ".")?;
        if host.is_empty() {
            return Err(E::InvalidDocument);
        }
        let prefix = text(value, "protocol").map_or_else(
            || {
                if host.starts_with("{{") {
                    String::new()
                } else {
                    "https://".into()
                }
            },
            |protocol| format!("{protocol}://"),
        );
        let path = joined("path", "/")?;
        let port = text(value, "port")
            .filter(|value| !value.is_empty())
            .map_or(String::new(), |value| format!(":{value}"));
        format!("{prefix}{host}{port}/{}", path.trim_start_matches('/'))
    } else {
        return Err(E::InvalidDocument);
    };
    if noteworthy(value, "variable") {
        warnings.insert("postman_path_variables");
    }
    if noteworthy(value, "auth") {
        warnings.insert("postman_url_auth");
    }
    if reqwest::Url::parse(&literal)
        .is_ok_and(|url| !url.username().is_empty() || url.password().is_some())
    {
        return Err(E::InvalidRequest);
    }
    let (base, inline) = split_query(&literal);
    let structured = list(value, "query")?;
    let params = if structured.is_empty() {
        inline
            .into_iter()
            .map(|field| row(field.name, field.value, true, warnings))
            .collect()
    } else {
        read_rows(structured, warnings)?
    };
    Ok((base, params))
}

fn request(value: &Value, item: &Value, warnings: &mut Warnings) -> Result<Request> {
    features(value, warnings);
    let url = if value.is_string() {
        value
    } else {
        value.get("url").ok_or(E::InvalidDocument)?
    };
    let (url, params) = read_url(url, warnings)?;
    let mut headers = match value.get("header") {
        Some(Value::String(raw)) => raw
            .lines()
            .filter(|line| !line.trim().is_empty())
            .map(|line| {
                let (key, value) = line.split_once(':').ok_or(E::InvalidDocument)?;
                Ok(row(
                    key.trim().into(),
                    value.trim_start().into(),
                    true,
                    warnings,
                ))
            })
            .collect::<Result<Vec<_>>>()?,
        _ => read_rows(list(value, "header")?, warnings)?,
    };
    let mut body = SavedBody {
        format: BodyFormat::None,
        content: String::new(),
    };
    if let Some(value) = value.get("body").filter(|value| {
        !value.is_null() && value.get("disabled").and_then(Value::as_bool) != Some(true)
    }) {
        match value.get("mode").and_then(Value::as_str) {
            Some("raw") => {
                body.content = text(value, "raw").ok_or(E::InvalidDocument)?;
                let language = value
                    .pointer("/options/raw/language")
                    .and_then(Value::as_str);
                let content_type = headers
                    .iter()
                    .find(|row| row.enabled && row.name.eq_ignore_ascii_case("content-type"));
                body.format = if language == Some("json")
                    || content_type.is_some_and(|row| row.value.contains("json"))
                {
                    BodyFormat::Json
                } else {
                    if content_type.is_none() {
                        let media_type = match language {
                            Some("xml") => Some("application/xml"),
                            Some("html") => Some("text/html"),
                            Some("javascript") => Some("application/javascript"),
                            _ => None,
                        };
                        if let Some(media_type) = media_type {
                            headers.push(row(
                                "Content-Type".into(),
                                media_type.into(),
                                true,
                                warnings,
                            ));
                        }
                    }
                    BodyFormat::Text
                };
            }
            Some("file" | "formdata") => {
                warnings.insert("postman_file_body");
            }
            _ => {
                warnings.insert("postman_unsupported_body");
            }
        }
    }
    let (auth, auth_secret) = read_auth(value.get("auth"), warnings);
    Ok(Request {
        metadata: Metadata {
            name: text(item, "name").unwrap_or_else(|| "Imported request".into()),
            description: note(value).or_else(|| note(item)),
        },
        method: text(value, "method").unwrap_or_else(|| "GET".into()),
        url,
        params,
        headers,
        body,
        body_secret: None,
        auth,
        auth_secret,
        execution: None,
    })
}

fn items(
    values: &[Value],
    warnings: &mut Warnings,
    depth: usize,
    total: &mut usize,
) -> Result<Vec<Item>> {
    if depth > MAX_DEPTH {
        return Err(E::LimitExceeded);
    }
    *total += values.len();
    if *total > 2_000 {
        return Err(E::LimitExceeded);
    }
    values
        .iter()
        .map(|item| {
            features(item, warnings);
            match (item.get("item"), item.get("request")) {
                (Some(children), None) => {
                    let children = children.as_array().ok_or(E::InvalidDocument)?;
                    let (auth, auth_secret) = read_auth(item.get("auth"), warnings);
                    Ok(Item::Folder {
                        metadata: Metadata {
                            name: text(item, "name").ok_or(E::InvalidDocument)?,
                            description: note(item),
                        },
                        auth,
                        auth_secret,
                        items: items(children, warnings, depth + 1, total)?,
                    })
                }
                (None, Some(value)) => Ok(Item::Request {
                    request: Box::new(request(value, item, warnings)?),
                }),
                _ => Err(E::InvalidDocument),
            }
        })
        .collect()
}

pub(super) fn read(value: Value) -> Result<Parsed> {
    let mut warnings = Warnings::new();
    features(&value, &mut warnings);
    if let Some(info) = value.get("info") {
        let schema = text(info, "schema").ok_or(E::InvalidDocument)?;
        let schema_url = reqwest::Url::parse(&schema).map_err(|_| E::UnsupportedFormat)?;
        if !matches!(
            schema_url.host_str(),
            Some("schema.getpostman.com" | "schema.postman.com")
        ) {
            return Err(E::UnsupportedFormat);
        }
        let format = match schema_url
            .path_segments()
            .and_then(|segments| segments.filter(|value| value.starts_with("v2.")).next())
        {
            Some("v2.0.0") => Format::Postman20,
            Some("v2.1.0") => Format::Postman21,
            _ => return Err(E::UnsupportedVersion),
        };
        let (auth, auth_secret) = read_auth(value.get("auth"), &mut warnings);
        let payload = Payload::Collection(Collection {
            metadata: Metadata {
                name: text(info, "name").ok_or(E::InvalidDocument)?,
                description: note(info),
            },
            auth,
            auth_secret,
            variables: read_variables(list(&value, "variable")?, &mut warnings)?,
            items: items(list(&value, "item")?, &mut warnings, 0, &mut 0)?,
        });
        return Ok(Parsed {
            format,
            payload,
            warnings,
        });
    }
    if value
        .get("_postman_variable_scope")
        .and_then(Value::as_str)
        .is_some_and(|scope| scope != "environment")
    {
        return Err(E::UnsupportedFormat);
    }
    if value.get("values").is_some_and(Value::is_array) {
        let payload = Payload::Environment(Environment {
            name: text(&value, "name").ok_or(E::InvalidDocument)?,
            variables: read_variables(list(&value, "values")?, &mut warnings)?,
        });
        return Ok(Parsed {
            format: Format::PostmanEnvironment,
            payload,
            warnings,
        });
    }
    Err(E::UnsupportedFormat)
}

fn write_auth(entry: SavedAuth) -> Option<Value> {
    let (name, data) = match entry {
        SavedAuth::Inherit => return None,
        SavedAuth::None => ("noauth", vec![]),
        SavedAuth::Basic { username, template } => (
            "basic",
            vec![
                ("username", username),
                ("password", template.unwrap_or_default()),
            ],
        ),
        SavedAuth::Bearer { template } => ("bearer", vec![("token", template.unwrap_or_default())]),
        SavedAuth::ApiKey {
            name,
            template,
            placement,
        } => (
            "apikey",
            vec![
                ("key", name),
                ("value", template.unwrap_or_default()),
                (
                    "in",
                    if placement == KeyPlacement::Query {
                        "query"
                    } else {
                        "header"
                    }
                    .into(),
                ),
            ],
        ),
    };
    let mut object = json!({ "type": name });
    if !data.is_empty() {
        object[name] = Value::Array(
            data.into_iter()
                .map(|(key, value)| json!({ "key": key, "value": value, "type": "string" }))
                .collect(),
        );
    }
    Some(object)
}

fn set_description(value: &mut Value, description: Option<String>) {
    if let Some(description) = description {
        value["description"] = json!(description);
    }
}

fn set_auth(value: &mut Value, auth: SavedAuth) {
    if let Some(auth) = write_auth(auth) {
        value["auth"] = auth;
    }
}

fn write_variables(values: Vec<Variable>, environment: bool) -> Vec<Value> {
    values.into_iter().map(|row| {
        let secret = row.secret || sensitive_name(&row.name);
        let value = if secret { String::new() } else { row.value.unwrap_or_default() };
        let mut output = if environment {
            json!({ "key": row.name, "value": value, "enabled": row.enabled, "type": if secret { "secret" } else { "default" } })
        } else {
            json!({ "key": row.name, "value": value, "disabled": !row.enabled, "type": "string" })
        };
        set_description(&mut output, row.description);
        output
    }).collect()
}

fn write_items(values: Vec<Item>, warnings: &mut Warnings) -> Vec<Value> {
    values.into_iter().map(|item| {
        match item {
            Item::Folder { metadata, auth, items, .. } => {
                let mut output = json!({ "name": metadata.name, "item": write_items(items, warnings) });
                set_description(&mut output, metadata.description);
                set_auth(&mut output, auth);
                output
            }
            Item::Request { request } => {
                let Request { metadata, method, url, params, headers, body, auth, execution, .. } = *request;
                if execution.is_some() { warnings.insert("postman_execution"); }
                let (base, inline) = split_query(&url);
                let mut query: Vec<Value> = inline.iter().map(|field| json!({ "key": field.name, "value": field.value })).collect();
                let mut enabled = inline;
                for param in params.into_iter().filter(|row| !row.private) {
                    query.push(json!({ "key": param.name, "value": param.value, "disabled": !param.enabled }));
                    if param.enabled { enabled.push(Field { name: param.name, value: param.value }); }
                }
                let raw = super::curl::append_query(&base, &enabled);
                let mut request = json!({
                    "method": method,
                    "url": { "raw": raw, "query": query },
                    "header": headers.into_iter().filter(|row| !row.private)
                        .map(|row| json!({ "key": row.name, "value": row.value, "disabled": !row.enabled })).collect::<Vec<_>>(),
                });
                if !matches!(body.format, BodyFormat::None) {
                    request["body"] = json!({ "mode": "raw", "raw": body.content,
                        "options": { "raw": { "language": if matches!(body.format, BodyFormat::Json) { "json" } else { "text" } } } });
                }
                set_auth(&mut request, auth);
                set_description(&mut request, metadata.description);
                json!({ "name": metadata.name, "request": request })
            }
        }
    }).collect()
}

pub(super) fn collection(value: Collection, warnings: &mut Warnings) -> Value {
    if value.variables.iter().any(|variable| variable.secret) {
        warnings.insert("postman_secret_classification");
    }
    let mut info = json!({ "name": value.metadata.name, "schema": SCHEMA });
    set_description(&mut info, value.metadata.description);
    let mut output = json!({ "info": info, "item": write_items(value.items, warnings),
        "variable": write_variables(value.variables, false) });
    set_auth(&mut output, value.auth);
    output
}

pub(super) fn environment(value: Environment) -> Value {
    json!({ "name": value.name, "_postman_variable_scope": "environment",
        "values": write_variables(value.variables, true) })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::portable::{ExportFormat, parse_json, serialize};

    #[test]
    fn maps_postman_versions_hierarchy_and_order_without_executing_features() {
        for version in ["v2.0.0", "v2.1.0"] {
            let fixture = json!({ "info": { "name": "Examples", "schema": format!("https://schema.getpostman.com/json/collection/{version}/collection.json") },
                "auth": { "type": "bearer", "bearer": if version == "v2.0.0" { json!({"token":"{{access_token}}"}) } else { json!([{"key":"token","value":"{{access_token}}"}]) } },
                "item": [{"name": "Nested", "item": [{"name":"One", "request":{
                    "method":"POST", "url":{"raw":"{{base_url}}/one?a=1", "query":[{"key":"a","value":"1"},{"key":"a","value":"2","disabled":true}]},
                    "header":[{"key":"X-Tag","value":"a"},{"key":"X-Tag","value":"b","disabled":true}],
                    "body":{"mode":"raw","raw":"{\"foo\":1}","options":{"raw":{"language":"json"}}}
                }},{"name":"Two","request":{"method":"PUT","url":"https://example.test/two","body":{"mode":"formdata","formdata":[]},
                    "auth":{"type":"oauth2"}}}]}],
                "event":[{"listen":"test","script":{"exec":["fixture-only"]}}],
            });
            let parsed = parse_json(&serde_json::to_vec(&fixture).unwrap()).unwrap();
            assert!(parsed.warnings.contains("postman_scripts"));
            assert!(parsed.warnings.contains("postman_file_body"));
            assert!(parsed.warnings.contains("postman_unsupported_auth"));
            let mut notices = Warnings::new();
            let bytes = serialize(
                parsed.payload,
                ExportFormat::PostmanCollection,
                &mut notices,
            )
            .unwrap();
            let imported = parse_json(&bytes).unwrap();
            let Payload::Collection(collection) = imported.payload else {
                panic!("expected collection");
            };
            assert!(
                matches!(collection.auth, SavedAuth::Bearer { template: Some(ref token) } if token == "{{access_token}}")
            );
            let [Item::Folder { items, .. }] = collection.items.as_slice() else {
                panic!("expected folder");
            };
            let [Item::Request { request }, Item::Request { .. }] = items.as_slice() else {
                panic!("expected ordered requests");
            };
            assert_eq!(request.url, "{{base_url}}/one");
            assert_eq!(request.params[0].name, request.params[1].name);
            assert!(!request.params[1].enabled);
            assert!(!request.headers[1].enabled);
        }
    }

    #[test]
    fn environments_keep_secrets_only_in_memory() {
        let parsed = parse_json(br#"{"name":"Local","_postman_variable_scope":"environment","values":[{"key":"host","value":"local.test"},{"key":"private","type":"secret","value":"fixture-value","enabled":false}]}"#).unwrap();
        let Payload::Environment(environment) = &parsed.payload else {
            panic!("expected environment");
        };
        assert_eq!(
            environment.variables[1].session_value.as_deref(),
            Some("fixture-value")
        );
        let bytes = serialize(
            parsed.payload,
            ExportFormat::PostmanEnvironment,
            &mut Warnings::new(),
        )
        .unwrap();
        let output = String::from_utf8(bytes).unwrap();
        assert!(!output.contains("fixture-value"));
        assert!(output.contains("\"secret\""));
    }
}
