mod model;
mod request;
mod response;

pub use model::*;

use std::{
    error::Error,
    fmt, io,
    sync::Arc,
    time::{Duration, Instant},
};

use reqwest::{
    Client, ClientBuilder, Method,
    dns::{Name, Resolve, Resolving},
};

pub const RESPONSE_LIMIT: usize = 25 * 1024 * 1024;
const MAX_TIMEOUT_MS: u64 = 600_000;
const MAX_REDIRECTS: u8 = 30;

#[derive(Clone)]
pub struct HttpEngine {
    client: Client,
    limit: usize,
}

impl HttpEngine {
    pub fn new() -> Result<Self, HttpError> {
        Self::from_builder(Self::client_builder())
    }

    fn client_builder() -> ClientBuilder {
        if rustls::crypto::CryptoProvider::get_default().is_none() {
            let _ = rustls::crypto::ring::default_provider().install_default();
        }
        Client::builder()
            .no_proxy()
            .redirect(reqwest::redirect::Policy::none())
            .referer(false)
            .retry(reqwest::retry::never())
            .dns_resolver(Arc::new(SystemDns))
    }

    fn from_builder(builder: ClientBuilder) -> Result<Self, HttpError> {
        Ok(Self {
            client: builder.build().map_err(|_| HttpError::Native)?,
            limit: RESPONSE_LIMIT,
        })
    }

    pub async fn execute(&self, input: RequestInput) -> Result<HttpResponse, HttpError> {
        self.execute_protected(input, RequestPrivacy::default())
            .await
    }

    pub async fn execute_protected(
        &self,
        input: RequestInput,
        mut privacy: RequestPrivacy,
    ) -> Result<HttpResponse, HttpError> {
        privacy.url |= matches!(
            &input.auth,
            Authentication::ApiKey {
                placement: KeyPlacement::Query,
                ..
            }
        );
        let start = Instant::now();
        let settings = &input.settings;
        if !(1..=MAX_TIMEOUT_MS).contains(&settings.timeout_ms)
            || settings.max_redirects > MAX_REDIRECTS
        {
            return Err(HttpError::InvalidSettings);
        }
        let timeout = Duration::from_millis(settings.timeout_ms);
        let follow_redirects = settings.follow_redirects;
        let max_redirects = settings.max_redirects;
        let mut request = request::prepare(&self.client, input)?;
        let remaining = timeout.saturating_sub(start.elapsed());

        tokio::time::timeout(remaining, async {
            let mut redirects = Vec::new();
            loop {
                let outgoing = request.try_clone().ok_or(HttpError::Native)?;
                let response = self
                    .client
                    .execute(outgoing)
                    .await
                    .map_err(|error| classify_transport(&error))?;
                if follow_redirects
                    && request::follow(
                        &mut request,
                        &response,
                        &mut redirects,
                        max_redirects,
                        privacy,
                    )?
                {
                    continue;
                }
                let mut response = response::collect(
                    response,
                    redirects,
                    start,
                    request.method() == Method::HEAD,
                    self.limit,
                )
                .await?;
                if privacy.url {
                    response.final_url = "[redacted]".into();
                    for hop in &mut response.redirects {
                        hop.from_url = "[redacted]".into();
                        hop.to_url = "[redacted]".into();
                    }
                }
                return Ok(response);
            }
        })
        .await
        .map_err(|_| HttpError::Timeout)?
    }
}

#[derive(Debug)]
struct DnsFailure;

impl fmt::Display for DnsFailure {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        formatter.write_str("name resolution failed")
    }
}

impl Error for DnsFailure {}

struct SystemDns;

impl Resolve for SystemDns {
    fn resolve(&self, name: Name) -> Resolving {
        Box::pin(async move {
            let addresses = tokio::net::lookup_host((name.as_str(), 0))
                .await
                .map_err(|_| DnsFailure)?
                .collect::<Vec<_>>();
            Ok(Box::new(addresses.into_iter()) as reqwest::dns::Addrs)
        })
    }
}

fn classify_transport(error: &reqwest::Error) -> HttpError {
    if error.is_timeout() {
        return HttpError::Timeout;
    }
    let mut cause: Option<&(dyn Error + 'static)> = Some(error);
    while let Some(error) = cause {
        if error.is::<DnsFailure>() {
            return HttpError::Dns;
        }
        if error.is::<rustls::Error>() {
            return HttpError::Tls;
        }
        if error.downcast_ref::<io::Error>().is_some_and(|error| {
            matches!(
                error.kind(),
                io::ErrorKind::ConnectionReset
                    | io::ErrorKind::ConnectionAborted
                    | io::ErrorKind::BrokenPipe
                    | io::ErrorKind::UnexpectedEof
            )
        }) || error
            .downcast_ref::<hyper::Error>()
            .is_some_and(hyper::Error::is_incomplete_message)
        {
            return HttpError::ConnectionReset;
        }
        cause = error
            .downcast_ref::<io::Error>()
            .and_then(io::Error::get_ref)
            .map(|inner| inner as &(dyn Error + 'static))
            .or_else(|| error.source());
    }
    if error.is_body() {
        return HttpError::ConnectionReset;
    }
    HttpError::Connection
}

#[cfg(test)]
mod tests;
