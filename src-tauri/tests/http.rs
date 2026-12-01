use std::{io::Write, sync::Arc, time::Duration};

use async_compression::tokio::write::{BrotliEncoder, ZlibEncoder, ZstdEncoder};
use flate2::{Compression, write::GzEncoder};
use req::http::{
    Authentication, ExecutionSettings, Field, HttpEngine, HttpError, KeyPlacement, RESPONSE_LIMIT,
    RequestBody, RequestInput, ResponseBody,
};
use tokio::{
    io::{AsyncBufReadExt, AsyncReadExt, AsyncWriteExt, BufReader},
    net::{TcpListener, TcpStream},
    sync::Barrier,
    task::{JoinHandle, JoinSet},
};

struct Captured {
    request_line: String,
    headers: Vec<(String, String)>,
    body: Vec<u8>,
}

struct Reply {
    status: &'static str,
    headers: Vec<(&'static str, String)>,
    body: Vec<u8>,
    after_headers: Duration,
    barrier: Option<Arc<Barrier>>,
}

impl Reply {
    fn text(body: impl Into<String>) -> Self {
        Self {
            status: "200 OK",
            headers: vec![("Content-Type", "text/plain; charset=utf-8".into())],
            body: body.into().into_bytes(),
            after_headers: Duration::ZERO,
            barrier: None,
        }
    }

    fn redirect(status: &'static str, location: impl Into<String>) -> Self {
        let mut reply = Self::text("");
        reply.status = status;
        reply.headers.push(("Location", location.into()));
        reply
    }
}

struct Server {
    url: String,
    handle: JoinHandle<()>,
}

impl Drop for Server {
    fn drop(&mut self) {
        self.handle.abort();
    }
}

async fn exchange(stream: TcpStream, handler: impl Fn(&Captured) -> Reply) -> std::io::Result<()> {
    let mut stream = BufReader::new(stream);
    let mut request_line = String::new();
    stream.read_line(&mut request_line).await?;
    let mut headers = Vec::new();
    loop {
        let mut line = String::new();
        if stream.read_line(&mut line).await? == 0 || line == "\r\n" {
            break;
        }
        if let Some((name, value)) = line.split_once(':') {
            headers.push((name.to_ascii_lowercase(), value.trim().to_owned()));
        }
    }
    let length = headers
        .iter()
        .find(|(name, _)| name == "content-length")
        .and_then(|(_, length)| length.parse().ok())
        .unwrap_or(0);
    let mut body = vec![0; length];
    stream.read_exact(&mut body).await?;
    let reply = handler(&Captured {
        request_line: request_line.trim_end().to_owned(),
        headers,
        body,
    });
    if let Some(barrier) = reply.barrier {
        barrier.wait().await;
    }
    let mut headers = format!(
        "HTTP/1.1 {}\r\nConnection: close\r\nContent-Length: {}\r\n",
        reply.status,
        reply.body.len()
    );
    for (name, value) in reply.headers {
        headers.push_str(&format!("{name}: {value}\r\n"));
    }
    headers.push_str("\r\n");
    let socket = stream.get_mut();
    socket.write_all(headers.as_bytes()).await?;
    tokio::time::sleep(reply.after_headers).await;
    socket.write_all(&reply.body).await?;
    socket.shutdown().await
}

async fn serve(handler: impl Fn(&Captured) -> Reply + Send + Sync + 'static) -> Server {
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let url = format!("http://{}", listener.local_addr().unwrap());
    let handler = Arc::new(handler);
    let handle = tokio::spawn(async move {
        let mut clients = JoinSet::new();
        loop {
            tokio::select! {
                accepted = listener.accept() => {
                    let (stream, _) = accepted.unwrap();
                    let handler = handler.clone();
                    clients.spawn(async move { let _ = exchange(stream, |request| handler(request)).await; });
                }
                joined = clients.join_next(), if !clients.is_empty() => {
                    joined.unwrap().unwrap();
                }
            }
        }
    });
    Server { url, handle }
}

fn input(url: impl Into<String>) -> RequestInput {
    RequestInput {
        method: "GET".into(),
        url: url.into(),
        params: vec![],
        headers: vec![],
        body: RequestBody::None,
        auth: Authentication::None,
        settings: ExecutionSettings {
            timeout_ms: 3000,
            follow_redirects: true,
            max_redirects: 10,
        },
    }
}

fn field(name: &str, value: &str) -> Field {
    Field {
        name: name.into(),
        value: value.into(),
    }
}

fn text(body: ResponseBody) -> String {
    if let ResponseBody::Text { text } = body {
        text
    } else {
        panic!("expected text")
    }
}

#[tokio::test]
async fn methods_query_headers_and_unicode_content() {
    let server = serve(|request| {
        if request.request_line.starts_with("HEAD ") {
            return Reply::text("");
        }
        Reply::text(format!(
            "{}\n{}\n{}",
            request.request_line,
            request
                .headers
                .iter()
                .filter(|(name, _)| name == "x-tag")
                .map(|(_, value)| value.as_str())
                .collect::<Vec<_>>()
                .join(","),
            std::str::from_utf8(&request.body).unwrap(),
        ))
    })
    .await;
    let engine = HttpEngine::new().unwrap();
    for method in [
        "GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS", "PROPFIND",
    ] {
        let mut request = input(format!("{}/café?q=original%20value", server.url));
        request.method = method.into();
        request.params = vec![field("q", "雪 &+"), field("q", "")];
        request.headers = vec![field("X-Tag", "One"), field("x-tag", "Two")];
        if method == "POST" {
            request.body = RequestBody::Json {
                content: "{ \"name\": \"雪\" }".into(),
            };
        }
        let result = engine.execute(request).await.unwrap();
        assert_eq!(result.status, 200);
        assert_eq!(result.version, "HTTP/1.1");
        assert!(result.elapsed_ms > 0.0);
        if method == "HEAD" {
            assert!(matches!(result.body, ResponseBody::Empty));
        } else {
            let result = text(result.body);
            assert!(result.starts_with(&format!(
                "{method} /caf%C3%A9?q=original%20value&q=%E9%9B%AA+%26%2B&q= HTTP/1.1\nOne,Two\n"
            )));
            if method == "POST" {
                assert!(result.ends_with("{ \"name\": \"雪\" }"));
            }
        }
    }
}

#[tokio::test]
async fn api_keys_apply_by_placement_and_remain_private_across_origins() {
    let remote = serve(|request| {
        Reply::text(
            request
                .headers
                .iter()
                .find(|(name, _)| name == "x-api-key")
                .map_or("absent", |(_, value)| value),
        )
    })
    .await;
    let target = remote.url.clone();
    let server = serve(move |request| {
        if request.request_line.starts_with("GET /redirect") {
            return Reply::redirect("302 Found", format!("{target}/?api_key=ignored"));
        }
        Reply::text(request.request_line.clone())
    })
    .await;
    let engine = HttpEngine::new().unwrap();
    let auth = |placement| Authentication::ApiKey {
        name: if placement == KeyPlacement::Header {
            "x-api-key"
        } else {
            "api_key"
        }
        .into(),
        value: "temporary-fixture".into(),
        placement,
    };
    let mut request = input(format!("{}/", remote.url));
    request.auth = auth(KeyPlacement::Header);
    assert_eq!(
        text(engine.execute(request).await.unwrap().body),
        "temporary-fixture"
    );

    let mut request = input(format!("{}/", server.url));
    request.auth = auth(KeyPlacement::Query);
    let response = engine.execute(request).await.unwrap();
    assert!(text(response.body).contains("api_key=temporary-fixture"));
    assert_eq!(response.final_url, "[redacted]");

    let mut request = input(format!("{}/?api_key=manual", server.url));
    request.auth = auth(KeyPlacement::Query);
    assert!(matches!(
        engine.execute(request).await,
        Err(HttpError::ConflictingAuth)
    ));
    let mut request = input(format!("{}/", server.url));
    request.auth = auth(KeyPlacement::Header);
    request.headers.push(field("X-API-KEY", "manual"));
    assert!(matches!(
        engine.execute(request).await,
        Err(HttpError::ConflictingAuth)
    ));

    let mut request = input(format!("{}/redirect", server.url));
    request.auth = auth(KeyPlacement::Header);
    assert_eq!(text(engine.execute(request).await.unwrap().body), "absent");
    let mut request = input(format!("{}/redirect", server.url));
    request.auth = auth(KeyPlacement::Query);
    assert!(matches!(
        engine.execute(request).await,
        Err(HttpError::UnsafeRedirect)
    ));
}

#[tokio::test]
async fn authentication_and_user_content_type() {
    let server = serve(|request| {
        let headers = request
            .headers
            .iter()
            .filter(|(name, _)| matches!(name.as_str(), "authorization" | "content-type"))
            .map(|(name, value)| format!("{name}={value}"))
            .collect::<Vec<_>>()
            .join("\n");
        Reply::text(format!(
            "{headers}\n{}",
            std::str::from_utf8(&request.body).unwrap()
        ))
    })
    .await;
    let engine = HttpEngine::new().unwrap();
    let mut request = input(&server.url);
    request.method = "POST".into();
    request.body = RequestBody::Text {
        content: "hello 雪".into(),
    };
    request.auth = Authentication::Basic {
        username: "user".into(),
        password: "pass".into(),
    };
    let result = text(engine.execute(request).await.unwrap().body);
    assert!(result.contains("authorization=Basic dXNlcjpwYXNz"));
    assert!(result.contains("content-type=text/plain; charset=utf-8"));
    assert!(result.ends_with("hello 雪"));
    let mut request = input(&server.url);
    request.body = RequestBody::Json {
        content: String::new(),
    };
    request
        .headers
        .push(field("Content-Type", "application/vnd.example+json"));
    request.auth = Authentication::Bearer {
        token: "sample-token".into(),
    };
    let result = text(engine.execute(request).await.unwrap().body);
    assert!(result.contains("authorization=Bearer sample-token"));
    assert!(result.contains("content-type=application/vnd.example+json"));
}

#[tokio::test]
async fn redirect_policy_tracks_hops_and_protects_cross_origin_credentials() {
    let destination = serve(|request| {
        let headers = request
            .headers
            .iter()
            .filter(|(name, _)| {
                matches!(
                    name.as_str(),
                    "x-api-key" | "authorization" | "cookie" | "referer"
                )
            })
            .map(|(name, _)| name.as_str())
            .collect::<Vec<_>>()
            .join(",");
        Reply::text(format!("{}\n{headers}", request.request_line))
    })
    .await;
    let final_url = format!("{}/final", destination.url);
    let target = final_url.clone();
    let source = serve(move |request| {
        if request.request_line.contains("/start ") {
            Reply::redirect("302 Found", "/next")
        } else if request.request_line.contains("/invalid ") {
            Reply::redirect("302 Found", "file:///example")
        } else {
            assert!(
                request
                    .headers
                    .iter()
                    .any(|(name, _)| name == "authorization")
            );
            Reply::redirect("307 Temporary Redirect", &target)
        }
    })
    .await;
    let engine = HttpEngine::new().unwrap();
    let mut request = input(format!("{}/start", source.url));
    request.method = "POST".into();
    request.headers = vec![
        field("Authorization", "Bearer sample"),
        field("Cookie", "session=sample"),
        field("X-API-Key", "sample"),
        field("Referer", "https://example.com/?sample=yes"),
    ];
    let result = engine.execute(request).await.unwrap();
    assert_eq!(result.final_url, final_url);
    assert_eq!(
        result
            .redirects
            .iter()
            .map(|hop| hop.status)
            .collect::<Vec<_>>(),
        [302, 307]
    );
    assert_eq!(text(result.body), "GET /final HTTP/1.1\n");

    let mut request = input(format!("{}/start", source.url));
    request.settings.follow_redirects = false;
    assert_eq!(engine.execute(request).await.unwrap().status, 302);
    let mut request = input(format!("{}/start", source.url));
    request.settings.max_redirects = 0;
    assert!(matches!(
        engine.execute(request).await,
        Err(HttpError::RedirectLimit)
    ));
    assert!(matches!(
        engine
            .execute(input(format!("{}/invalid", source.url)))
            .await,
        Err(HttpError::InvalidRedirect)
    ));
}

#[tokio::test]
async fn actual_status_duplicate_headers_and_cookies_are_retained() {
    let server = serve(|_| {
        let mut reply = Reply::text("error details");
        reply.status = "503 Service Outage";
        reply.headers.extend([
            ("X-Value", "first".into()),
            ("X-Value", "second".into()),
            ("Set-Cookie", "first=one; Secure; HttpOnly; SameSite=Lax; Path=/; Domain=example.test; Max-Age=20; Expires=Wed, 21 Oct 2037 07:28:00 GMT".into()),
            ("Set-Cookie", "second=two".into()),
        ]);
        reply
    }).await;
    let response = HttpEngine::new()
        .unwrap()
        .execute(input(&server.url))
        .await
        .unwrap();
    assert_eq!(response.status, 503);
    assert_eq!(response.status_text.as_deref(), Some("Service Outage"));
    assert_eq!(text(response.body), "error details");
    assert_eq!(
        response
            .headers
            .iter()
            .filter(|header| header.name == "x-value")
            .map(|header| header.value.as_str())
            .collect::<Vec<_>>(),
        ["first", "second"]
    );
    let cookie = &response.cookies[0];
    assert_eq!(cookie.secure, Some(true));
    assert_eq!(cookie.http_only, Some(true));
    assert_eq!(cookie.domain.as_deref(), Some("example.test"));
    assert_eq!(cookie.path.as_deref(), Some("/"));
    assert_eq!(cookie.same_site.as_deref(), Some("Lax"));
    assert!(cookie.expires_at.is_some());
    assert_eq!(cookie.max_age_seconds, Some(20));
    assert_eq!(response.cookies[1].name, "second");
}

#[tokio::test]
async fn compression_binary_empty_invalid_encoding_and_preview_limit() {
    let encoded = |size| {
        let mut encoder = GzEncoder::new(Vec::new(), Compression::fast());
        encoder.write_all(&vec![b'x'; size]).unwrap();
        encoder.finish().unwrap()
    };
    let small = encoded(128);
    let large = encoded(RESPONSE_LIMIT + 1);
    let server = serve(move |request| {
        let mut reply = Reply::text("");
        if request.request_line.contains("/empty ") {
            reply.status = "204 No Content";
            reply.headers.push(("Content-Encoding", "gzip".into()));
        } else if request.request_line.contains("/binary ") {
            reply.headers = vec![("Content-Type", "application/octet-stream".into())];
            reply.body = vec![0, 1, 255];
        } else if request.request_line.contains("/invalid-text ") {
            reply.body = vec![255];
        } else {
            reply.headers.push(("Content-Encoding", "gzip".into()));
            reply.body = if request.request_line.contains("/broken ") {
                vec![0, 1, 255]
            } else if request.request_line.contains("/large ") {
                large.clone()
            } else {
                small.clone()
            };
        }
        reply
    })
    .await;
    let engine = HttpEngine::new().unwrap();
    let result = engine
        .execute(input(format!("{}/small", server.url)))
        .await
        .unwrap();
    assert_eq!(result.decoded_bytes, 128);
    assert!(!result.truncated);
    assert!(
        result
            .headers
            .iter()
            .any(|header| header.name == "content-encoding" && header.value == "gzip")
    );
    let result = engine
        .execute(input(format!("{}/large", server.url)))
        .await
        .unwrap();
    assert_eq!(result.decoded_bytes, RESPONSE_LIMIT);
    assert!(result.truncated);
    assert_eq!(text(result.body).len(), RESPONSE_LIMIT);
    for (path, kind) in [
        ("empty", "empty"),
        ("binary", "binary"),
        ("invalid-text", "invalid-text"),
    ] {
        let result = engine
            .execute(input(format!("{}/{path}", server.url)))
            .await
            .unwrap();
        assert_eq!(
            match result.body {
                ResponseBody::Empty => "empty",
                ResponseBody::Binary => "binary",
                ResponseBody::InvalidText { .. } => "invalid-text",
                ResponseBody::Text { .. } => "text",
            },
            kind
        );
    }
    assert!(matches!(
        engine
            .execute(input(format!("{}/broken", server.url)))
            .await,
        Err(HttpError::Decode)
    ));
}

#[tokio::test]
async fn decodes_other_http_compression_layers_and_declared_charset() {
    let bytes = [0x63, 0x61, 0x66, 0xe9];
    let mut zlib = ZlibEncoder::new(Vec::new());
    zlib.write_all(&bytes).await.unwrap();
    zlib.shutdown().await.unwrap();
    let deflate = zlib.into_inner();
    let mut zstd = ZstdEncoder::new(Vec::new());
    zstd.write_all(&bytes).await.unwrap();
    zstd.shutdown().await.unwrap();
    let zstd = zstd.into_inner();

    let mut gzip = GzEncoder::new(Vec::new(), Compression::fast());
    gzip.write_all(&bytes).unwrap();
    let mut brotli = BrotliEncoder::new(Vec::new());
    brotli.write_all(&gzip.finish().unwrap()).await.unwrap();
    brotli.shutdown().await.unwrap();
    let stacked = brotli.into_inner();

    let server = serve(move |request| {
        let (encoding, body) = if request.request_line.contains("/deflate ") {
            ("deflate", deflate.clone())
        } else if request.request_line.contains("/zstd ") {
            ("zstd", zstd.clone())
        } else {
            ("gzip, br", stacked.clone())
        };
        let mut reply = Reply::text("");
        reply.headers = vec![
            ("Content-Type", "text/plain; charset=windows-1252".into()),
            ("Content-Encoding", encoding.into()),
        ];
        reply.body = body;
        reply
    })
    .await;
    let engine = HttpEngine::new().unwrap();
    for path in ["deflate", "zstd", "stacked"] {
        let response = engine
            .execute(input(format!("{}/{path}", server.url)))
            .await
            .unwrap();
        assert_eq!(response.decoded_bytes, 4);
        assert_eq!(text(response.body), "café");
    }
}

#[tokio::test]
async fn connection_failure_and_early_body_close_have_distinct_errors() {
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let url = format!("http://{}/", listener.local_addr().unwrap());
    let server = tokio::spawn(async move {
        let (mut stream, _) = listener.accept().await.unwrap();
        let mut buffer = [0; 1024];
        assert!(stream.read(&mut buffer).await.unwrap() > 0);
        stream
            .write_all(b"HTTP/1.1 200 OK\r\nContent-Length: 6\r\n\r\nx")
            .await
            .unwrap();
        stream.shutdown().await.unwrap();
    });
    let engine = HttpEngine::new().unwrap();
    assert_eq!(
        engine.execute(input(&url)).await.err(),
        Some(HttpError::ConnectionReset)
    );
    server.await.unwrap();
    assert_eq!(
        engine.execute(input(&url)).await.err(),
        Some(HttpError::Connection)
    );
}

#[tokio::test]
async fn timeout_covers_body_and_requests_run_concurrently() {
    let barrier = Arc::new(Barrier::new(2));
    let server = serve(move |request| {
        let mut reply = Reply::text("finished");
        if request.request_line.contains("/slow ") {
            reply.after_headers = Duration::from_secs(5);
        } else {
            reply.barrier = Some(barrier.clone());
        }
        reply
    })
    .await;
    let engine = HttpEngine::new().unwrap();
    let mut slow = input(format!("{}/slow", server.url));
    slow.settings.timeout_ms = 100;
    assert!(matches!(
        engine.execute(slow).await,
        Err(HttpError::Timeout)
    ));
    let (first, second) = tokio::join!(
        engine.execute(input(format!("{}/first", server.url))),
        engine.execute(input(format!("{}/second", server.url))),
    );
    assert!(first.is_ok() && second.is_ok());
}

#[tokio::test]
async fn concurrent_requests_keep_their_own_environment_snapshots() {
    use req::storage::{
        EnvironmentChange, ExecutionContext, ExecutionScope, SecretChange, Store, VariableInput,
        VariableScope,
    };

    let barrier = Arc::new(Barrier::new(2));
    let server = serve(move |request| Reply {
        barrier: Some(barrier.clone()),
        ..Reply::text(request.request_line.clone())
    })
    .await;
    let path = tempfile::tempdir().unwrap();
    let mut store = Store::open(&path.path().join("concurrency.sqlite3")).unwrap();
    let workspace_id = store.initialize(None).unwrap().active_id;
    let scope = ExecutionScope {
        workspace_id,
        request_id: None,
        hide_url: false,
    };
    let mut sends = Vec::new();
    for (name, value) in [("Dev", "dev"), ("Stage", "stage")] {
        let state = store
            .change_environment(
                &scope.workspace_id,
                EnvironmentChange::Create { name: name.into() },
            )
            .unwrap();
        let id = state.environments.last().unwrap().id.clone();
        store
            .save_variable(
                &scope.workspace_id,
                VariableInput {
                    id: None,
                    scope: VariableScope::Environment { id: id.clone() },
                    name: "path".into(),
                    value: Some(value.into()),
                    description: None,
                    enabled: true,
                    secret: false,
                },
                SecretChange::Keep,
            )
            .unwrap();
        let template = input(format!("{}/{{{{path}}}}", server.url));
        let context = ExecutionContext {
            environment_id: Some(id),
            ..Default::default()
        };
        sends.push(store.resolve_request(template, &scope, &context).unwrap());
    }
    let mut sends = sends.into_iter();
    let (first, first_privacy) = sends.next().unwrap();
    let (second, second_privacy) = sends.next().unwrap();
    let engine = HttpEngine::new().unwrap();
    let (first, second) = tokio::join!(
        engine.execute_protected(first, first_privacy),
        engine.execute_protected(second, second_privacy),
    );
    assert!(text(first.unwrap().body).starts_with("GET /dev "));
    assert!(text(second.unwrap().body).starts_with("GET /stage "));
}

#[tokio::test]
async fn invalid_requests_return_safe_structured_errors() {
    let engine = HttpEngine::new().unwrap();
    for (url, error) in [
        ("invalid", HttpError::InvalidUrl),
        ("http:/example.test", HttpError::InvalidUrl),
        ("file:///example", HttpError::UnsupportedScheme),
        ("http://user:pass@example.test/", HttpError::UrlCredentials),
    ] {
        assert_eq!(engine.execute(input(url)).await.err(), Some(error));
    }
    for (header, error) in [
        (
            field("bad name", "value"),
            HttpError::InvalidHeaderName { row: 1 },
        ),
        (
            field("X-Test", "bad\nvalue"),
            HttpError::InvalidHeaderValue { row: 1 },
        ),
        (field("Content-Length", "9"), HttpError::InvalidFraming),
    ] {
        let mut request = input("http://127.0.0.1/");
        request.headers.push(header);
        assert_eq!(engine.execute(request).await.err(), Some(error));
    }
    let mut request = input("http://127.0.0.1/");
    request
        .headers
        .push(field("authorization", "Bearer manual"));
    request.auth = Authentication::Bearer {
        token: "configured".into(),
    };
    assert_eq!(
        engine.execute(request).await.err(),
        Some(HttpError::ConflictingAuth)
    );
}
