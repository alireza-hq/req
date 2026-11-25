use super::*;
use rustls::pki_types::PrivatePkcs8KeyDer;
use tokio::{
    io::{AsyncBufReadExt, AsyncWriteExt, BufReader},
    net::TcpListener,
};
use tokio_rustls::TlsAcceptor;

fn get(url: String) -> RequestInput {
    RequestInput {
        method: "GET".into(),
        url,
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

#[tokio::test]
async fn uses_https_with_a_trusted_certificate_and_rejects_an_untrusted_one() {
    let identity = rcgen::generate_simple_self_signed(vec!["127.0.0.1".into()]).unwrap();
    let certificate = identity.cert.der().clone();
    let verifier = reqwest::Certificate::from_der(&certificate).unwrap();
    let trusted =
        HttpEngine::from_builder(HttpEngine::client_builder().tls_certs_only([verifier])).unwrap();
    let server_config = rustls::ServerConfig::builder()
        .with_no_client_auth()
        .with_single_cert(
            vec![certificate],
            PrivatePkcs8KeyDer::from(identity.signing_key.serialize_der()).into(),
        )
        .unwrap();
    let acceptor = TlsAcceptor::from(Arc::new(server_config));
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let url = format!("https://{}/", listener.local_addr().unwrap());
    let server = tokio::spawn(async move {
        for _ in 0..2 {
            let (socket, _) = listener.accept().await.unwrap();
            let Ok(stream) = acceptor.accept(socket).await else {
                continue;
            };
            let mut stream = BufReader::new(stream);
            loop {
                let mut line = String::new();
                if stream.read_line(&mut line).await.unwrap() == 0 || line == "\r\n" {
                    break;
                }
            }
            let stream = stream.get_mut();
            stream
                .write_all(b"HTTP/1.1 200 OK\r\nContent-Length: 2\r\nConnection: close\r\n\r\nOK")
                .await
                .unwrap();
            stream.shutdown().await.unwrap();
        }
    });
    let response = trusted.execute(get(url.clone())).await.unwrap();
    assert!(matches!(response.body, ResponseBody::Text { text } if text == "OK"));
    let failure = HttpEngine::new().unwrap().execute(get(url)).await.err();
    assert_eq!(failure, Some(HttpError::Tls));
    server.await.unwrap();
}

#[tokio::test]
async fn classifies_resolution_errors_without_a_live_dns_service() {
    struct FailingDns;
    impl Resolve for FailingDns {
        fn resolve(&self, _: Name) -> Resolving {
            Box::pin(async { Err(Box::new(DnsFailure) as Box<dyn Error + Send + Sync>) })
        }
    }
    let engine =
        HttpEngine::from_builder(HttpEngine::client_builder().dns_resolver(Arc::new(FailingDns)))
            .unwrap();
    assert!(matches!(
        engine.execute(get("http://missing.test/".into())).await,
        Err(HttpError::Dns)
    ));
}
