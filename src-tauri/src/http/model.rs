use serde::{Deserialize, Serialize};

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RequestInput {
    pub method: String,
    pub url: String,
    pub params: Vec<Field>,
    pub headers: Vec<Field>,
    pub body: RequestBody,
    pub auth: Authentication,
    pub settings: ExecutionSettings,
}

#[derive(Deserialize, Serialize)]
pub struct Field {
    pub name: String,
    pub value: String,
}

#[derive(Deserialize, Serialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum RequestBody {
    None,
    Json { content: String },
    Text { content: String },
}

#[derive(Deserialize, Serialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum Authentication {
    None,
    Inherit,
    Basic {
        username: String,
        password: String,
    },
    Bearer {
        token: String,
    },
    ApiKey {
        name: String,
        value: String,
        placement: KeyPlacement,
    },
}

#[derive(Clone, Copy, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum KeyPlacement {
    Header,
    Query,
}

#[derive(Clone, Copy, Default)]
pub struct RequestPrivacy {
    pub url: bool,
    pub body: bool,
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExecutionSettings {
    pub timeout_ms: u64,
    pub follow_redirects: bool,
    pub max_redirects: u8,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HttpResponse {
    pub status: u16,
    pub status_text: Option<String>,
    pub version: &'static str,
    pub final_url: String,
    pub headers: Vec<ResponseHeader>,
    pub body: ResponseBody,
    pub content_type: Option<String>,
    pub decoded_bytes: usize,
    pub elapsed_ms: f64,
    pub redirects: Vec<RedirectHop>,
    pub cookies: Vec<ResponseCookie>,
    pub truncated: bool,
}

#[derive(Serialize)]
pub struct ResponseHeader {
    pub name: String,
    pub value: String,
}

#[derive(Serialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum ResponseBody {
    Empty,
    Text { text: String },
    Binary,
    InvalidText { charset: String },
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RedirectHop {
    pub status: u16,
    pub from_url: String,
    pub to_url: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ResponseCookie {
    pub name: String,
    pub value: String,
    pub domain: Option<String>,
    pub path: Option<String>,
    pub expires_at: Option<i64>,
    pub max_age_seconds: Option<i64>,
    pub secure: Option<bool>,
    pub http_only: Option<bool>,
    pub same_site: Option<String>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(tag = "code", rename_all = "snake_case")]
pub enum HttpError {
    InvalidUrl,
    UnsupportedScheme,
    UrlCredentials,
    InvalidMethod,
    InvalidHeaderName { row: usize },
    InvalidHeaderValue { row: usize },
    InvalidFraming,
    InvalidAuth,
    ConflictingAuth,
    InvalidSettings,
    Dns,
    Connection,
    ConnectionReset,
    Tls,
    Timeout,
    RedirectLimit,
    InvalidRedirect,
    UnsafeRedirect,
    InvalidVariable,
    MissingVariable,
    CircularVariable,
    VariableLimit,
    CredentialMissing,
    CredentialUnavailable,
    Decode,
    Cancelled,
    Busy,
    Native,
}
