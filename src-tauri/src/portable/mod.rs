pub mod curl;
mod model;
mod postman;

pub use model::*;

use serde::Serialize;

pub const JSON_LIMIT: usize = 8 * 1024 * 1024;
pub const CURL_LIMIT: usize = 256 * 1024;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(tag = "code", rename_all = "snake_case")]
pub enum PortableError {
    TooLarge,
    InvalidCurl,
    UnsafeSyntax,
    UnsupportedOption,
    AmbiguousCurl,
    FileReference,
    UnsafeTls,
    InvalidRequest,
    InvalidJson,
    InvalidDocument,
    UnsupportedFormat,
    UnsupportedVersion,
    LimitExceeded,
    Conflict,
    ApprovalRequired,
    FileAccess,
    CredentialUnavailable,
    NotFound,
    SensitiveRedirect,
    UnresolvedVariable,
    Expired,
    Cancelled,
    Storage,
}

pub type Result<T> = std::result::Result<T, PortableError>;
