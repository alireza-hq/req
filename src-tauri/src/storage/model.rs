use serde::{Deserialize, Serialize};

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Entry {
    pub id: String,
    pub name: String,
    pub description: Option<String>,
    pub position: i64,
    pub created_at: i64,
    pub modified_at: i64,
}

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Destination {
    pub collection_id: String,
    pub folder_id: Option<String>,
}

#[derive(Clone, Copy, Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum NodeKind {
    Collection,
    Folder,
    Request,
}

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq, Eq)]
pub struct NodeRef {
    pub kind: NodeKind,
    pub id: String,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Folder {
    #[serde(flatten)]
    pub entry: Entry,
    pub collection_id: String,
    pub parent_id: Option<String>,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SavedRequest {
    #[serde(flatten)]
    pub entry: Entry,
    #[serde(flatten)]
    pub destination: Destination,
    pub method: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Tree {
    pub workspace_id: String,
    pub collections: Vec<Entry>,
    pub folders: Vec<Folder>,
    pub requests: Vec<SavedRequest>,
}

#[derive(Clone, Copy, Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ExecutionOptions {
    pub timeout_ms: u32,
    pub follow_redirects: bool,
    pub max_redirects: u8,
}

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Preferences {
    pub theme: String,
    pub sidebar_width: u16,
    pub request_percent: u8,
    pub execution: ExecutionOptions,
}

impl Default for Preferences {
    fn default() -> Self {
        Self {
            theme: "dark".into(),
            sidebar_width: 252,
            request_percent: 51,
            execution: ExecutionOptions {
                timeout_ms: 30_000,
                follow_redirects: true,
                max_redirects: 10,
            },
        }
    }
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkspaceState {
    pub workspaces: Vec<Entry>,
    pub active_id: String,
    pub preferences: Preferences,
    pub tree: Tree,
}

#[derive(Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum WorkspaceChange {
    Create {
        name: String,
        description: Option<String>,
    },
    Rename {
        id: String,
        name: String,
    },
    Select {
        id: String,
    },
    Delete {
        id: String,
    },
}

#[derive(Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum TreeChange {
    CreateCollection {
        name: String,
        description: Option<String>,
    },
    CreateFolder {
        name: String,
        description: Option<String>,
        destination: Destination,
    },
    Rename {
        node: NodeRef,
        name: String,
    },
    Delete {
        node: NodeRef,
    },
    Duplicate {
        node: NodeRef,
    },
    Move {
        node: NodeRef,
        destination: Destination,
        index: usize,
    },
    SaveRequest {
        request: Box<RequestData>,
        destination: Option<Destination>,
    },
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TreeUpdate {
    pub tree: Tree,
    pub id: Option<String>,
}

#[derive(Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct RequestData {
    pub id: String,
    pub name: String,
    pub description: Option<String>,
    pub method: String,
    pub url: String,
    pub configuration: RequestConfiguration,
}

#[derive(Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct RequestConfiguration {
    pub params: Vec<RequestField>,
    pub headers: Vec<RequestField>,
    pub body: SavedBody,
    pub auth: SavedAuth,
    pub execution: Option<ExecutionOptions>,
    #[serde(default)]
    pub keep_body: bool,
    #[serde(default)]
    pub url_session_only: bool,
}

#[derive(Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct RequestField {
    pub id: String,
    pub name: String,
    pub value: String,
    pub enabled: bool,
    #[serde(default)]
    pub session_only: bool,
}

#[derive(Clone, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct SavedBody {
    pub format: BodyFormat,
    pub content: String,
}

#[derive(Clone, Copy, Deserialize, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum BodyFormat {
    None,
    Json,
    Text,
}

#[derive(Clone, Default, Deserialize, Serialize)]
#[serde(tag = "kind", rename_all = "snake_case", deny_unknown_fields)]
pub enum SavedAuth {
    #[default]
    Inherit,
    None,
    Basic {
        #[serde(default)]
        username: String,
        #[serde(default)]
        template: Option<String>,
    },
    Bearer {
        #[serde(default)]
        template: Option<String>,
    },
    ApiKey {
        name: String,
        placement: crate::http::KeyPlacement,
        #[serde(default)]
        template: Option<String>,
    },
}

#[derive(Clone, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ExecutionScope {
    pub workspace_id: String,
    pub request_id: Option<String>,
    #[serde(default)]
    pub hide_url: bool,
}

#[derive(Clone, Copy)]
pub enum HistoryOutcome {
    Completed { status: u16, decoded_bytes: usize },
    Failed(crate::http::HttpError),
    Cancelled,
}

pub struct RecordExecution {
    pub scope: ExecutionScope,
    pub method: String,
    pub origin: String,
    pub executed_at: i64,
    pub outcome: HistoryOutcome,
    pub duration_ms: f64,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HistoryEntry {
    pub id: String,
    pub request_id: Option<String>,
    pub method: String,
    pub url: String,
    pub executed_at: i64,
    pub outcome: String,
    pub status: Option<u16>,
    pub duration_ms: f64,
    pub decoded_bytes: Option<i64>,
    pub error_category: Option<String>,
}
