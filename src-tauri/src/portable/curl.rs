use serde::Serialize;

use super::{CURL_LIMIT, PortableError as E, Result};
use crate::{
    http::{Authentication, ExecutionSettings, Field, RequestBody, RequestInput},
    variables::valid_template_url,
};

#[derive(Serialize)]
pub struct CurlImport {
    pub request: RequestInput,
    pub warnings: Vec<&'static str>,
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum Quote {
    Unquoted,
    Single,
    Double,
}

fn words(command: &str) -> Result<Vec<String>> {
    let command = command.trim();
    let powershell = command
        .split_whitespace()
        .next()
        .is_some_and(|first| first.eq_ignore_ascii_case("curl.exe"))
        || command.contains("`\n")
        || command.contains("`\r\n");
    let escape = if powershell { '`' } else { '\\' };
    let mut quote = Quote::Unquoted;
    let mut tokens = Vec::new();
    let mut token = String::new();
    let mut started = false;
    let mut current = command.chars().peekable();
    while let Some(character) = current.next() {
        if character == '\0' {
            return Err(E::UnsafeSyntax);
        }
        if quote != Quote::Single && character == escape {
            let next = current.next().ok_or(E::InvalidCurl)?;
            if next == '\n' || (next == '\r' && current.next_if_eq(&'\n').is_some()) {
                continue;
            }
            if powershell
                && matches!(
                    next,
                    'n' | 'r' | 't' | '0' | 'a' | 'b' | 'e' | 'f' | 'u' | 'v'
                )
            {
                return Err(E::UnsupportedOption);
            }
            if !powershell && quote == Quote::Double && !matches!(next, '$' | '`' | '"' | '\\') {
                token.push('\\');
            }
            token.push(next);
            started = true;
            continue;
        }
        match (quote, character) {
            (Quote::Unquoted, '\n' | '\r') => return Err(E::UnsafeSyntax),
            (Quote::Unquoted, value) if value.is_whitespace() => {
                if started {
                    tokens.push(std::mem::take(&mut token));
                    started = false;
                }
            }
            (Quote::Unquoted, '\'') => {
                started = true;
                quote = Quote::Single;
            }
            (Quote::Unquoted, '"') => {
                started = true;
                quote = Quote::Double;
            }
            (Quote::Single, '\'') if powershell && current.next_if_eq(&'\'').is_some() => {
                token.push('\'')
            }
            (Quote::Single, '\'') | (Quote::Double, '"') => quote = Quote::Unquoted,
            (Quote::Unquoted, ';' | '|' | '&' | '<' | '>' | '(' | ')' | '#' | '$' | '`')
            | (Quote::Double, '$' | '`') => return Err(E::UnsafeSyntax),
            (_, value) => {
                token.push(value);
                started = true;
            }
        }
        if tokens.len() > 1024 {
            return Err(E::LimitExceeded);
        }
    }
    if quote != Quote::Unquoted {
        return Err(E::InvalidCurl);
    }
    if started {
        tokens.push(token);
    }
    Ok(tokens)
}

#[derive(Default)]
struct Options {
    url: Option<String>,
    method: Option<String>,
    headers: Vec<Field>,
    data: Vec<String>,
    json: bool,
    basic: Option<(String, String)>,
    head: bool,
    follow: bool,
    globoff: bool,
    redirects: Option<u8>,
    timeout: Option<u64>,
}

fn put<T>(slot: &mut Option<T>, value: T) -> Result<()> {
    if slot.replace(value).is_some() {
        return Err(E::AmbiguousCurl);
    }
    Ok(())
}

fn header(value: &str) -> Result<Field> {
    if value.starts_with('@') {
        return Err(E::FileReference);
    }
    let (name, value) = if let Some((name, value)) = value.split_once(':') {
        if value.is_empty() {
            return Err(E::UnsupportedOption);
        }
        (name, value.trim_start_matches([' ', '\t']))
    } else {
        (value.strip_suffix(';').ok_or(E::InvalidRequest)?, "")
    };
    reqwest::header::HeaderName::from_bytes(name.as_bytes()).map_err(|_| E::InvalidRequest)?;
    reqwest::header::HeaderValue::from_bytes(value.as_bytes()).map_err(|_| E::InvalidRequest)?;
    Ok(Field {
        name: name.into(),
        value: value.into(),
    })
}

fn timeout(value: &str) -> Result<u64> {
    let (seconds, fraction) = value.split_once('.').unwrap_or((value, ""));
    if fraction.len() > 3 || !fraction.bytes().all(|byte| byte.is_ascii_digit()) {
        return Err(E::UnsupportedOption);
    }
    let seconds = seconds.parse::<u64>().map_err(|_| E::InvalidRequest)?;
    let millis = fraction.parse::<u64>().unwrap_or(0) * 10u64.pow(3 - fraction.len() as u32);
    let total = seconds
        .checked_mul(1000)
        .and_then(|seconds| seconds.checked_add(millis))
        .ok_or(E::InvalidRequest)?;
    if !(1..=600_000).contains(&total) {
        return Err(E::UnsupportedOption);
    }
    Ok(total)
}

fn options(tokens: Vec<String>) -> Result<Options> {
    let mut result = Options::default();
    let mut tokens = tokens.into_iter();
    if !tokens.next().is_some_and(|first| {
        first.eq_ignore_ascii_case("curl") || first.eq_ignore_ascii_case("curl.exe")
    }) {
        return Err(E::InvalidCurl);
    }
    let mut first = true;
    let mut positional = false;
    while let Some(token) = tokens.next() {
        if positional || !token.starts_with('-') {
            put(&mut result.url, token)?;
            first = false;
            continue;
        }
        let (flag, inline) = if token.starts_with("--") {
            token
                .split_once('=')
                .map_or((token.as_str(), None), |(flag, value)| (flag, Some(value)))
        } else if token.len() > 2 && matches!(token.as_bytes()[1], b'X' | b'H' | b'd' | b'u') {
            (&token[..2], Some(&token[2..]))
        } else {
            (token.as_str(), None)
        };
        let mut argument = || {
            inline
                .map(str::to_owned)
                .or_else(|| tokens.next())
                .ok_or(E::InvalidCurl)
        };
        match flag {
            "--" if inline.is_none() => positional = true,
            "-q" | "--disable" if first && inline.is_none() => {}
            "-g" | "--globoff" if inline.is_none() => result.globoff = true,
            "-I" | "--head" if inline.is_none() => result.head = true,
            "-L" | "--location" if inline.is_none() => result.follow = true,
            "-k" | "--insecure" => return Err(E::UnsafeTls),
            "-X" | "--request" => put(&mut result.method, argument()?)?,
            "--url" => put(&mut result.url, argument()?)?,
            "-H" | "--header" => result.headers.push(header(&argument()?)?),
            "--max-time" | "-m" => put(&mut result.timeout, timeout(&argument()?)?)?,
            "--max-redirs" => {
                let count = argument()?
                    .parse::<u8>()
                    .map_err(|_| E::UnsupportedOption)?;
                if count > 30 {
                    return Err(E::UnsupportedOption);
                }
                put(&mut result.redirects, count)?;
            }
            "-u" | "--user" => {
                let value = argument()?;
                let (username, password) = value.split_once(':').ok_or(E::UnsupportedOption)?;
                put(&mut result.basic, (username.into(), password.into()))?;
            }
            "-d" | "--data" | "--data-raw" | "--data-binary" | "--json" => {
                let body = argument()?;
                if flag != "--data-raw" && body.starts_with('@') {
                    return Err(E::FileReference);
                }
                if !result.data.is_empty() && result.json != (flag == "--json") {
                    return Err(E::AmbiguousCurl);
                }
                result.json = flag == "--json";
                result.data.push(body);
            }
            "--form" | "-F" | "--upload-file" | "-T" | "--config" | "-K" | "--netrc"
            | "--netrc-file" => return Err(E::FileReference),
            _ => return Err(E::UnsupportedOption),
        }
        first = false;
    }
    Ok(result)
}

pub fn parse(command: &str) -> Result<CurlImport> {
    if command.len() > CURL_LIMIT {
        return Err(E::TooLarge);
    }
    let mut options = options(words(command)?)?;
    let url = options.url.take().ok_or(E::InvalidCurl)?;
    if url.len() > 16 * 1024
        || url.trim() != url
        || url.contains('\\')
        || url.chars().any(char::is_control)
    {
        return Err(E::InvalidRequest);
    }
    if url.contains("{{") {
        if !valid_template_url(&url) {
            return Err(E::InvalidRequest);
        }
    } else {
        let parsed = reqwest::Url::parse(&url).map_err(|_| E::InvalidRequest)?;
        if !matches!(parsed.scheme(), "http" | "https")
            || !parsed.username().is_empty()
            || parsed.password().is_some()
        {
            return Err(E::InvalidRequest);
        }
    }
    let path = url.split_once("://").map_or(url.as_str(), |(_, rest)| {
        let authority = rest.find(['/', '?', '#']).unwrap_or(rest.len());
        &rest[authority..]
    });
    if !options.globoff && path.contains(['{', '}', '[', ']']) && !url.contains("{{") {
        return Err(E::UnsupportedOption);
    }
    if (options.head && !options.data.is_empty()) || options.headers.len() > 256 {
        return Err(E::AmbiguousCurl);
    }
    if options.redirects.is_some() && !options.follow {
        return Err(E::AmbiguousCurl);
    }
    let method = options.method.unwrap_or_else(|| {
        if options.head {
            "HEAD"
        } else if options.data.is_empty() {
            "GET"
        } else {
            "POST"
        }
        .into()
    });
    if method.len() > 64 || reqwest::Method::from_bytes(method.as_bytes()).is_err() {
        return Err(E::InvalidRequest);
    }
    if options.head && method != "HEAD" {
        return Err(E::AmbiguousCurl);
    }
    let mut warnings = Vec::new();
    if options.timeout.is_none() {
        warnings.push("curl_timeout_default");
    }
    if options.follow && options.redirects.is_none() {
        warnings.push("curl_redirect_limit");
    }
    let authorization: Vec<_> = options
        .headers
        .iter()
        .enumerate()
        .filter(|(_, row)| row.name.eq_ignore_ascii_case("authorization"))
        .collect();
    let auth = if let Some((username, password)) = options.basic {
        if !authorization.is_empty() {
            return Err(E::AmbiguousCurl);
        }
        Authentication::Basic { username, password }
    } else if let [(index, row)] = authorization.as_slice()
        && let Some((scheme, value)) = row.value.split_once(' ')
        && scheme.eq_ignore_ascii_case("bearer")
        && !value.is_empty()
        && !value.chars().any(char::is_whitespace)
    {
        let token = value.to_owned();
        options.headers.remove(*index);
        Authentication::Bearer { token }
    } else {
        Authentication::None
    };
    if !matches!(auth, Authentication::None)
        || options
            .headers
            .iter()
            .any(|row| crate::storage::sensitive_name(&row.name))
        || reqwest::Url::parse(&url).is_ok_and(|url| {
            url.query_pairs()
                .any(|(key, _)| crate::storage::sensitive_name(&key))
        })
    {
        warnings.push("curl_private_draft");
    }
    let body = if options.data.is_empty() {
        RequestBody::None
    } else {
        let content = options.data.join(if options.json { "" } else { "&" });
        if !options
            .headers
            .iter()
            .any(|row| row.name.eq_ignore_ascii_case("content-type"))
        {
            options.headers.push(Field {
                name: "Content-Type".into(),
                value: if options.json {
                    "application/json"
                } else {
                    "application/x-www-form-urlencoded"
                }
                .into(),
            });
        }
        if options.json
            && !options
                .headers
                .iter()
                .any(|row| row.name.eq_ignore_ascii_case("accept"))
        {
            options.headers.push(Field {
                name: "Accept".into(),
                value: "application/json".into(),
            });
        }
        if options.json
            || options.headers.iter().any(|row| {
                row.name.eq_ignore_ascii_case("content-type") && row.value.contains("json")
            })
        {
            RequestBody::Json { content }
        } else {
            RequestBody::Text { content }
        }
    };
    Ok(CurlImport {
        warnings,
        request: RequestInput {
            method,
            url,
            params: Vec::new(),
            headers: options.headers,
            body,
            auth,
            settings: ExecutionSettings {
                timeout_ms: options.timeout.unwrap_or(30_000),
                follow_redirects: options.follow,
                max_redirects: options.redirects.unwrap_or(30),
            },
        },
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_ordered_headers_queries_and_explicit_methods() {
        let parsed = parse("curl -X PUT -H 'X-A: one' -H 'X-A: two' \\\n --json '{\"title\":\"a b\"}' --max-time 1.25 -L 'https://example.test/a?x=1&x=2'").unwrap();
        assert_eq!(parsed.request.method, "PUT");
        assert_eq!(parsed.request.headers[0].value, "one");
        assert_eq!(parsed.request.headers[1].value, "two");
        assert!(parsed.request.url.ends_with("?x=1&x=2"));
        assert_eq!(parsed.request.settings.timeout_ms, 1250);
        assert!(parsed.request.settings.follow_redirects);
        assert!(matches!(parsed.request.body, RequestBody::Json { .. }));
    }

    #[test]
    fn infers_methods_and_accepts_powershell_literal_arguments() {
        let parsed =
            parse("curl.exe `\r\n -d 'it''s literal $data' -u 'a:b:c' https://example.test")
                .unwrap();
        assert_eq!(parsed.request.method, "POST");
        assert!(
            matches!(parsed.request.body, RequestBody::Text { content } if content == "it's literal $data")
        );
        assert!(
            matches!(parsed.request.auth, Authentication::Basic { username, password } if username == "a" && password == "b:c")
        );
        assert_eq!(
            parse("curl -I https://example.test")
                .unwrap()
                .request
                .method,
            "HEAD"
        );
        assert!(matches!(
            parse("curl -H 'Authorization: Bearer local-test' https://example.test")
                .unwrap()
                .request
                .auth,
            Authentication::Bearer { .. }
        ));
    }

    #[test]
    fn refuses_unsupported_inputs_without_echoing_arguments() {
        for (command, expected) in [
            ("curl https://example.test; echo something", E::UnsafeSyntax),
            ("curl \"https://example.test/$(command)\"", E::UnsafeSyntax),
            ("curl https://example.test\nother-command", E::UnsafeSyntax),
            ("curl -H '@example' https://example.test", E::FileReference),
            (
                "curl --data-binary @- https://example.test",
                E::FileReference,
            ),
            ("curl --json=@file https://example.test", E::FileReference),
            ("curl -k https://example.test", E::UnsafeTls),
            (
                "curl --proxy something https://example.test",
                E::UnsupportedOption,
            ),
            (
                "curl https://example.test https://other.example.test",
                E::AmbiguousCurl,
            ),
        ] {
            assert_eq!(parse(command).err(), Some(expected));
        }
        assert!(parse("curl --data-raw '@text' https://example.test").is_ok());
    }
}
