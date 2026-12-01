use reqwest::{
    Client, Method, Request, Response, StatusCode, Url,
    header::{
        ACCEPT_ENCODING, AUTHORIZATION, CONTENT_ENCODING, CONTENT_LENGTH, CONTENT_TYPE, HeaderMap,
        HeaderName, HeaderValue, LOCATION, TRANSFER_ENCODING,
    },
};

use super::{
    Authentication, HttpError, KeyPlacement, RedirectHop, RequestBody, RequestInput, RequestPrivacy,
};

fn validate_url(url: &Url) -> Result<(), HttpError> {
    if !matches!(url.scheme(), "http" | "https") {
        return Err(HttpError::UnsupportedScheme);
    }
    if !url.username().is_empty() || url.password().is_some() {
        return Err(HttpError::UrlCredentials);
    }
    Ok(())
}

fn parse_url(value: &str) -> Result<Url, HttpError> {
    if value.trim() != value || value.chars().any(char::is_control) {
        return Err(HttpError::InvalidUrl);
    }
    let url = Url::parse(value).map_err(|_| HttpError::InvalidUrl)?;
    validate_url(&url)?;
    if !value
        .split_once("://")
        .is_some_and(|(_, rest)| !rest.is_empty() && !rest.starts_with(['/', '\\', '?', '#']))
        || value.contains('\\')
    {
        return Err(HttpError::InvalidUrl);
    }
    Ok(url)
}

pub(super) fn prepare(client: &Client, input: RequestInput) -> Result<Request, HttpError> {
    let method =
        Method::from_bytes(input.method.as_bytes()).map_err(|_| HttpError::InvalidMethod)?;
    let mut url = parse_url(&input.url)?;
    if !input.params.is_empty() {
        url.query_pairs_mut()
            .extend_pairs(input.params.iter().map(|field| (&field.name, &field.value)));
    }

    let mut headers = HeaderMap::new();
    for (index, header) in input.headers.into_iter().enumerate() {
        let row = index + 1;
        let name = HeaderName::from_bytes(header.name.as_bytes())
            .map_err(|_| HttpError::InvalidHeaderName { row })?;
        let mut value = HeaderValue::from_bytes(header.value.as_bytes())
            .map_err(|_| HttpError::InvalidHeaderValue { row })?;
        value.set_sensitive(matches!(
            name.as_str(),
            "authorization" | "cookie" | "proxy-authorization"
        ));
        headers.append(name, value);
    }
    let (body, default_type) = match input.body {
        RequestBody::None => (None, None),
        RequestBody::Json { content } => (Some(content), Some("application/json")),
        RequestBody::Text { content } => (Some(content), Some("text/plain; charset=utf-8")),
    };
    let content_lengths = headers.get_all(CONTENT_LENGTH);
    let mut lengths = content_lengths.iter();
    if headers.contains_key(TRANSFER_ENCODING)
        || lengths.next().is_some_and(|length| {
            length.to_str().ok().and_then(|value| value.parse().ok())
                != Some(body.as_ref().map_or(0, String::len))
        })
        || lengths.next().is_some()
    {
        return Err(HttpError::InvalidFraming);
    }
    if let Some(content_type) = default_type {
        headers
            .entry(CONTENT_TYPE)
            .or_insert(HeaderValue::from_static(content_type));
    }
    headers
        .entry(ACCEPT_ENCODING)
        .or_insert(HeaderValue::from_static("gzip, br, deflate, zstd"));

    if headers.contains_key(AUTHORIZATION)
        && matches!(
            input.auth,
            Authentication::Basic { .. } | Authentication::Bearer { .. }
        )
    {
        return Err(HttpError::ConflictingAuth);
    }
    if let Authentication::ApiKey {
        name,
        value,
        placement,
    } = &input.auth
    {
        if name.is_empty()
            || value.is_empty()
            || name.chars().chain(value.chars()).any(char::is_control)
        {
            return Err(HttpError::InvalidAuth);
        }
        match placement {
            KeyPlacement::Header => {
                let name =
                    HeaderName::from_bytes(name.as_bytes()).map_err(|_| HttpError::InvalidAuth)?;
                if headers.contains_key(&name) {
                    return Err(HttpError::ConflictingAuth);
                }
                if matches!(
                    name,
                    CONTENT_LENGTH | CONTENT_TYPE | TRANSFER_ENCODING | ACCEPT_ENCODING
                ) {
                    return Err(HttpError::InvalidAuth);
                }
                let mut value = HeaderValue::from_bytes(value.as_bytes())
                    .map_err(|_| HttpError::InvalidAuth)?;
                value.set_sensitive(true);
                headers.insert(name, value);
            }
            KeyPlacement::Query => {
                if url.query_pairs().any(|(key, _)| key == name.as_str()) {
                    return Err(HttpError::ConflictingAuth);
                }
                url.query_pairs_mut().append_pair(name, value);
            }
        }
    }
    let mut request = client.request(method, url).headers(headers);
    if let Some(body) = body {
        request = request.body(body);
    }
    request = match input.auth {
        Authentication::None | Authentication::Inherit | Authentication::ApiKey { .. } => request,
        Authentication::Basic { username, password } => {
            if username.contains(':')
                || username
                    .chars()
                    .chain(password.chars())
                    .any(char::is_control)
            {
                return Err(HttpError::InvalidAuth);
            }
            request.basic_auth(username, Some(password))
        }
        Authentication::Bearer { token } => {
            let base = token.trim_end_matches('=');
            if base.is_empty()
                || !base.bytes().all(|byte| {
                    byte.is_ascii_alphanumeric()
                        || matches!(byte, b'-' | b'.' | b'_' | b'~' | b'+' | b'/')
                })
            {
                return Err(HttpError::InvalidAuth);
            }
            request.bearer_auth(token)
        }
    };
    request.build().map_err(|_| HttpError::InvalidAuth)
}

pub(super) fn follow(
    request: &mut Request,
    response: &Response,
    redirects: &mut Vec<RedirectHop>,
    max_redirects: u8,
    privacy: RequestPrivacy,
) -> Result<bool, HttpError> {
    let status = response.status();
    if !matches!(status.as_u16(), 301 | 302 | 303 | 307 | 308) {
        return Ok(false);
    }
    let Some(location) = response.headers().get(LOCATION) else {
        return Ok(false);
    };
    if redirects.len() == usize::from(max_redirects) {
        return Err(HttpError::RedirectLimit);
    }
    let value = std::str::from_utf8(location.as_bytes()).map_err(|_| HttpError::InvalidRedirect)?;
    if value.trim() != value || value.chars().any(char::is_control) || value.contains('\\') {
        return Err(HttpError::InvalidRedirect);
    }
    let target = request
        .url()
        .join(value)
        .map_err(|_| HttpError::InvalidRedirect)?;
    validate_url(&target).map_err(|_| HttpError::InvalidRedirect)?;

    let cross_origin = request.url().origin() != target.origin();
    let rewrite = (matches!(status.as_u16(), 301 | 302) && request.method() == Method::POST)
        || (status == StatusCode::SEE_OTHER && request.method() != Method::HEAD);
    if cross_origin && (privacy.url || (privacy.body && !rewrite)) {
        return Err(HttpError::UnsafeRedirect);
    }
    redirects.push(RedirectHop {
        status: status.as_u16(),
        from_url: request.url().to_string(),
        to_url: target.to_string(),
    });
    *request.url_mut() = target;

    if cross_origin {
        // Custom credential headers are application-defined, so strip the entire user header set.
        let content_type = request.headers().get(CONTENT_TYPE).cloned();
        let headers = request.headers_mut();
        headers.clear();
        headers.insert(
            ACCEPT_ENCODING,
            HeaderValue::from_static("gzip, br, deflate, zstd"),
        );
        if let Some(value) = content_type
            && !value.is_sensitive()
            && value.to_str().is_ok_and(|value| {
                matches!(value, "application/json" | "text/plain; charset=utf-8")
            })
        {
            headers.insert(CONTENT_TYPE, value);
        }
    }
    if rewrite {
        *request.method_mut() = Method::GET;
        *request.body_mut() = None;
        for name in [CONTENT_TYPE, CONTENT_LENGTH, CONTENT_ENCODING] {
            request.headers_mut().remove(name);
        }
    }
    Ok(true)
}
