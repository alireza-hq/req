use std::collections::{BTreeSet, HashSet};

use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::{
    storage::{ExecutionOptions, SavedAuth, SavedBody, sensitive_name, valid_variable_name},
    variables::valid_template_url,
};

use super::{JSON_LIMIT, PortableError as E, Result, curl, postman};

const SCHEMA_VERSION: u64 = 1;
const MAX_NODES: usize = 2_000;
pub(super) const MAX_DEPTH: usize = 32;
const MAX_ROWS: usize = 256;
const MAX_BODY: usize = 4 * 1024 * 1024;
const MAX_VALUE: usize = 64 * 1024;

#[derive(Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Format {
    Curl,
    Postman20,
    Postman21,
    PostmanEnvironment,
    ReqCollection,
    ReqWorkspace,
}

#[derive(Clone, Copy, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ExportFormat {
    PostmanCollection,
    PostmanEnvironment,
    ReqCollection,
    ReqWorkspace,
}

#[derive(Deserialize, Serialize)]
#[serde(tag = "format", deny_unknown_fields)]
enum NativeDocument {
    #[serde(rename = "req.collection")]
    Collection {
        version: u64,
        collection: Collection,
    },
    #[serde(rename = "req.workspace")]
    Workspace { version: u64, workspace: Workspace },
}

#[derive(Default, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Metadata {
    pub name: String,
    pub description: Option<String>,
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Collection {
    pub metadata: Metadata,
    pub auth: SavedAuth,
    #[serde(skip)]
    pub auth_secret: Option<String>,
    pub variables: Vec<Variable>,
    pub items: Vec<Item>,
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Environment {
    pub name: String,
    pub variables: Vec<Variable>,
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Workspace {
    pub metadata: Metadata,
    pub collections: Vec<Collection>,
    pub environments: Vec<Environment>,
    pub globals: Vec<Variable>,
    pub active_environment: Option<usize>,
    pub execution_defaults: Option<ExecutionOptions>,
}

#[derive(Deserialize, Serialize)]
#[serde(tag = "kind", rename_all = "snake_case", deny_unknown_fields)]
pub enum Item {
    Folder {
        metadata: Metadata,
        auth: SavedAuth,
        #[serde(skip)]
        auth_secret: Option<String>,
        items: Vec<Item>,
    },
    Request {
        request: Box<Request>,
    },
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Request {
    pub metadata: Metadata,
    pub method: String,
    pub url: String,
    pub params: Vec<Row>,
    pub headers: Vec<Row>,
    pub body: SavedBody,
    #[serde(skip)]
    pub body_secret: Option<String>,
    pub auth: SavedAuth,
    #[serde(skip)]
    pub auth_secret: Option<String>,
    pub execution: Option<ExecutionOptions>,
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Row {
    pub name: String,
    pub value: String,
    pub enabled: bool,
    #[serde(default)]
    pub private: bool,
    #[serde(skip)]
    pub session_value: Option<String>,
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Variable {
    pub name: String,
    pub value: Option<String>,
    pub description: Option<String>,
    pub enabled: bool,
    pub secret: bool,
    #[serde(skip)]
    pub session_value: Option<String>,
}

pub enum Payload {
    Curl(curl::CurlImport),
    Collection(Collection),
    Environment(Environment),
    Workspace(Workspace),
}

impl Payload {
    pub fn name(&self) -> &str {
        match self {
            Self::Curl(_) => "Imported cURL request",
            Self::Collection(value) => &value.metadata.name,
            Self::Environment(value) => &value.name,
            Self::Workspace(value) => &value.metadata.name,
        }
    }

    pub fn rename(&mut self, name: String) {
        match self {
            Self::Curl(_) => {}
            Self::Collection(value) => value.metadata.name = name,
            Self::Environment(value) => value.name = name,
            Self::Workspace(value) => value.metadata.name = name,
        }
    }
}

pub type Warnings = BTreeSet<&'static str>;

pub struct Parsed {
    pub format: Format,
    pub payload: Payload,
    pub warnings: Warnings,
}

#[derive(Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Counts {
    pub collections: usize,
    pub environments: usize,
    pub folders: usize,
    pub requests: usize,
    pub variables: usize,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Summary {
    pub format: Format,
    pub name: String,
    pub collection_names: Vec<String>,
    pub environment_names: Vec<String>,
    pub counts: Counts,
    pub warnings: Warnings,
    pub can_store_environment_secrets: bool,
}

impl Parsed {
    pub fn summary(&self) -> Summary {
        let mut counts = Counts::default();
        let mut collection_names = Vec::new();
        let mut environment_names = Vec::new();
        let mut can_store_environment_secrets = false;
        match &self.payload {
            Payload::Curl(_) => counts.requests = 1,
            Payload::Collection(collection) => {
                count_collection(collection, &mut counts);
                collection_names.push(collection.metadata.name.clone());
            }
            Payload::Environment(environment) => {
                counts.environments = 1;
                counts.variables = environment.variables.len();
                environment_names.push(environment.name.clone());
                can_store_environment_secrets = environment
                    .variables
                    .iter()
                    .any(|variable| variable.session_value.is_some());
            }
            Payload::Workspace(workspace) => {
                counts.environments = workspace.environments.len();
                counts.variables = workspace.globals.len();
                for environment in &workspace.environments {
                    counts.variables += environment.variables.len();
                    environment_names.push(environment.name.clone());
                }
                for collection in &workspace.collections {
                    count_collection(collection, &mut counts);
                    collection_names.push(collection.metadata.name.clone());
                }
            }
        }
        Summary {
            format: self.format,
            name: self.payload.name().into(),
            collection_names,
            environment_names,
            counts,
            warnings: self.warnings.clone(),
            can_store_environment_secrets,
        }
    }
}

fn count_collection(collection: &Collection, counts: &mut Counts) {
    fn count(items: &[Item], counts: &mut Counts) {
        for item in items {
            match item {
                Item::Folder { items, .. } => {
                    counts.folders += 1;
                    count(items, counts);
                }
                Item::Request { .. } => counts.requests += 1,
            }
        }
    }
    counts.collections += 1;
    counts.variables += collection.variables.len();
    count(&collection.items, counts);
}

pub fn parse_curl(input: &str) -> Result<Parsed> {
    let imported = curl::parse(input)?;
    Ok(Parsed {
        format: Format::Curl,
        warnings: imported.warnings.iter().copied().collect(),
        payload: Payload::Curl(imported),
    })
}

pub fn parse_json(input: &[u8]) -> Result<Parsed> {
    if input.len() > JSON_LIMIT {
        return Err(E::TooLarge);
    }
    let input = input.strip_prefix(b"\xef\xbb\xbf").unwrap_or(input);
    let value: Value = serde_json::from_slice(input).map_err(|_| E::InvalidJson)?;
    let mut parsed = if let Some(format) = value.get("format") {
        let (kind, is_collection) = match format.as_str() {
            Some("req.collection") => (Format::ReqCollection, true),
            Some("req.workspace") => (Format::ReqWorkspace, false),
            _ => return Err(E::UnsupportedFormat),
        };
        if value.get("version").and_then(Value::as_u64) != Some(SCHEMA_VERSION) {
            return Err(E::UnsupportedVersion);
        }
        let document: NativeDocument =
            serde_json::from_value(value).map_err(|_| E::InvalidDocument)?;
        let payload = match document {
            NativeDocument::Collection { collection, .. } if is_collection => {
                Payload::Collection(collection)
            }
            NativeDocument::Workspace { workspace, .. } if !is_collection => {
                Payload::Workspace(workspace)
            }
            _ => return Err(E::InvalidDocument),
        };
        Parsed {
            format: kind,
            payload,
            warnings: Warnings::new(),
        }
    } else {
        postman::read(value)?
    };
    validate(&mut parsed.payload, &mut parsed.warnings)?;
    Ok(parsed)
}

pub fn name(name: &str) -> Result<&str> {
    let name = name.trim();
    if name.is_empty() || name.chars().count() > 80 || name.chars().any(char::is_control) {
        return Err(E::InvalidDocument);
    }
    Ok(name)
}

fn description(value: &Option<String>) -> Result<()> {
    if value
        .as_ref()
        .is_some_and(|text| text.len() > 4096 || text.contains('\0'))
    {
        return Err(E::InvalidDocument);
    }
    Ok(())
}

fn metadata(value: &Metadata) -> Result<()> {
    name(&value.name)?;
    description(&value.description)
}

fn execution(value: Option<ExecutionOptions>) -> Result<()> {
    if value
        .is_some_and(|value| !(1..=600_000).contains(&value.timeout_ms) || value.max_redirects > 30)
    {
        return Err(E::InvalidDocument);
    }
    Ok(())
}

fn auth(value: &SavedAuth) -> Result<()> {
    value.validate().map_err(|_| E::InvalidDocument)
}

fn variables(values: &mut [Variable], warnings: &mut Warnings) -> Result<()> {
    if values.len() > MAX_ROWS {
        return Err(E::LimitExceeded);
    }
    let mut names = HashSet::new();
    for variable in values {
        if !valid_variable_name(&variable.name) || !names.insert(&variable.name) {
            return Err(E::InvalidDocument);
        }
        description(&variable.description)?;
        if variable
            .value
            .as_ref()
            .is_some_and(|text| text.len() > MAX_VALUE)
            || variable
                .session_value
                .as_ref()
                .is_some_and(|text| text.len() > MAX_VALUE)
        {
            return Err(E::LimitExceeded);
        }
        if variable.secret || sensitive_name(&variable.name) {
            if variable.value.take().is_some() {
                warnings.insert("classified_values_removed");
            }
            variable.secret = true;
        } else {
            variable.value.get_or_insert_with(String::new);
        }
    }
    Ok(())
}

fn rows(values: &mut [Row], warnings: &mut Warnings, headers: bool) -> Result<()> {
    if values.len() > MAX_ROWS {
        return Err(E::LimitExceeded);
    }
    for row in values {
        if row.name.len() > 8 * 1024
            || row.name.contains('\0')
            || row.value.len() > MAX_VALUE
            || row.value.contains('\0')
            || row
                .session_value
                .as_ref()
                .is_some_and(|value| value.len() > MAX_VALUE)
        {
            return Err(E::LimitExceeded);
        }
        if headers
            && row.enabled
            && !(row.name.contains("{{") || row.name.trim().is_empty())
            && reqwest::header::HeaderName::from_bytes(row.name.as_bytes()).is_err()
        {
            return Err(E::InvalidRequest);
        }
        if headers
            && row.enabled
            && reqwest::header::HeaderValue::from_bytes(row.value.as_bytes()).is_err()
        {
            return Err(E::InvalidRequest);
        }
        if row.private
            || (sensitive_name(&row.name) && !crate::variables::template_only(&row.value))
        {
            if !row.value.is_empty() {
                warnings.insert("classified_values_removed");
            }
            row.value.clear();
            row.private = true;
        }
    }
    Ok(())
}

fn validate_request(request: &mut Request, warnings: &mut Warnings) -> Result<()> {
    metadata(&request.metadata)?;
    auth(&request.auth)?;
    execution(request.execution)?;
    if request.method.len() > 64
        || reqwest::Method::from_bytes(request.method.as_bytes()).is_err()
        || request.url.len() > 16 * 1024
        || request.url.trim() != request.url
        || request.url.chars().any(char::is_control)
        || request.url.contains('\\')
        || (!request.url.is_empty() && !valid_template_url(&request.url))
    {
        return Err(E::InvalidRequest);
    }
    if request.body.content.len() > MAX_BODY {
        return Err(E::LimitExceeded);
    }
    if sensitive_body(&request.body.content) {
        request.body_secret = Some(std::mem::take(&mut request.body.content));
        warnings.insert("classified_body_omitted");
    }
    let safe_url = crate::storage::saved_url(&request.url).map_err(|_| E::InvalidRequest)?;
    if safe_url != request.url && request.url.contains('?') {
        warnings.insert("classified_values_removed");
    }
    request.url = safe_url;
    rows(&mut request.params, warnings, false)?;
    rows(&mut request.headers, warnings, true)
}

pub fn sensitive_body(input: &str) -> bool {
    fn contains(value: &Value) -> bool {
        match value {
            Value::Object(values) => values.iter().any(|(key, value)| {
                (sensitive_name(key)
                    && !value.is_null()
                    && !value.as_str().is_some_and(|text| {
                        text.is_empty() || crate::variables::single_template(text)
                    }))
                    || contains(value)
            }),
            Value::Array(values) => values.iter().any(contains),
            _ => false,
        }
    }
    if let Ok(value) = serde_json::from_str::<Value>(input) {
        return contains(&value);
    }
    input.split(['&', '\n']).any(|segment| {
        segment.split_once('=').is_some_and(|(key, value)| {
            sensitive_name(key) && !value.is_empty() && !crate::variables::single_template(value)
        })
    })
}

fn collection(value: &mut Collection, warnings: &mut Warnings, count: &mut usize) -> Result<()> {
    metadata(&value.metadata)?;
    auth(&value.auth)?;
    variables(&mut value.variables, warnings)?;
    fn descend(
        items: &mut [Item],
        warnings: &mut Warnings,
        count: &mut usize,
        depth: usize,
    ) -> Result<()> {
        if depth > MAX_DEPTH {
            return Err(E::LimitExceeded);
        }
        *count += items.len();
        if *count > MAX_NODES {
            return Err(E::LimitExceeded);
        }
        for item in items {
            match item {
                Item::Folder {
                    metadata: info,
                    auth: profile,
                    items,
                    ..
                } => {
                    metadata(info)?;
                    auth(profile)?;
                    descend(items, warnings, count, depth + 1)?;
                }
                Item::Request { request } => validate_request(request, warnings)?,
            }
        }
        Ok(())
    }
    descend(&mut value.items, warnings, count, 0)
}

fn validate(payload: &mut Payload, warnings: &mut Warnings) -> Result<()> {
    match payload {
        Payload::Curl(_) => Ok(()),
        Payload::Collection(value) => collection(value, warnings, &mut 0),
        Payload::Environment(value) => {
            name(&value.name)?;
            variables(&mut value.variables, warnings)
        }
        Payload::Workspace(value) => {
            metadata(&value.metadata)?;
            execution(value.execution_defaults)?;
            if value.environments.len() > MAX_ROWS
                || value.collections.len() > MAX_ROWS
                || value
                    .active_environment
                    .is_some_and(|active| active >= value.environments.len())
            {
                return Err(E::LimitExceeded);
            }
            variables(&mut value.globals, warnings)?;
            for environment in &mut value.environments {
                name(&environment.name)?;
                variables(&mut environment.variables, warnings)?;
            }
            let mut count = 0;
            for entry in &mut value.collections {
                collection(entry, warnings, &mut count)?;
            }
            Ok(())
        }
    }
}

pub fn serialize(
    mut payload: Payload,
    format: ExportFormat,
    warnings: &mut Warnings,
) -> Result<Vec<u8>> {
    validate(&mut payload, warnings)?;
    let json = match (payload, format) {
        (Payload::Collection(collection), ExportFormat::ReqCollection) => {
            serde_json::to_string_pretty(&NativeDocument::Collection {
                version: SCHEMA_VERSION,
                collection,
            })
        }
        (Payload::Workspace(workspace), ExportFormat::ReqWorkspace) => {
            serde_json::to_string_pretty(&NativeDocument::Workspace {
                version: SCHEMA_VERSION,
                workspace,
            })
        }
        (Payload::Collection(collection), ExportFormat::PostmanCollection) => {
            serde_json::to_string_pretty(&postman::collection(collection, warnings))
        }
        (Payload::Environment(environment), ExportFormat::PostmanEnvironment) => {
            serde_json::to_string_pretty(&postman::environment(environment))
        }
        _ => return Err(E::UnsupportedFormat),
    }
    .map_err(|_| E::InvalidDocument)?;
    let mut bytes = json.into_bytes();
    bytes.push(b'\n');
    if bytes.len() > JSON_LIMIT {
        return Err(E::TooLarge);
    }
    Ok(bytes)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn refuses_future_malformed_oversized_and_deep_documents() {
        assert!(matches!(
            parse_json(br#"{"format":"req.workspace","version":2}"#),
            Err(E::UnsupportedVersion)
        ));
        assert!(matches!(parse_json(b"{oops"), Err(E::InvalidJson)));
        assert!(matches!(
            parse_json(&vec![b' '; JSON_LIMIT + 1]),
            Err(E::TooLarge)
        ));
        let mut item = serde_json::json!({"name":"One","request":{"url":"https://example.test","method":"GET"}});
        for _ in 0..MAX_DEPTH + 3 {
            item = serde_json::json!({"name":"Nested","item":[item]});
        }
        let fixture = serde_json::json!({"info":{"name":"Fixture","schema":"https://schema.getpostman.com/json/collection/v2.1.0/collection.json"},"item":[item]});
        assert!(matches!(
            parse_json(&serde_json::to_vec(&fixture).unwrap()),
            Err(E::LimitExceeded)
        ));
    }
}
