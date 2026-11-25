use std::{
    collections::HashMap,
    future::Future,
    sync::{Arc, Mutex},
};

use req::http::HttpError;
use tokio::sync::oneshot;
use uuid::Uuid;

const MAX_ACTIVE: usize = 8;

#[derive(Clone, Default)]
pub struct Executions {
    active: Arc<Mutex<HashMap<Uuid, Option<oneshot::Sender<()>>>>>,
}

pub struct Execution {
    registry: Executions,
    id: Uuid,
    cancelled: oneshot::Receiver<()>,
}

impl Executions {
    pub fn register(&self, id: Uuid) -> Result<Execution, HttpError> {
        let mut active = self.active.lock().map_err(|_| HttpError::Native)?;
        if active.contains_key(&id) {
            return Err(HttpError::Native);
        }
        if active.len() >= MAX_ACTIVE {
            return Err(HttpError::Busy);
        }
        let (signal, cancelled) = oneshot::channel();
        active.insert(id, Some(signal));
        Ok(Execution {
            registry: self.clone(),
            id,
            cancelled,
        })
    }

    pub fn cancel(&self, id: Uuid) -> Result<bool, HttpError> {
        let signal = self
            .active
            .lock()
            .map_err(|_| HttpError::Native)?
            .get_mut(&id)
            .and_then(Option::take);
        Ok(signal.is_some_and(|signal| signal.send(()).is_ok()))
    }
}

impl Execution {
    pub async fn run<T>(
        mut self,
        request: impl Future<Output = Result<T, HttpError>>,
    ) -> Result<T, HttpError> {
        tokio::select! {
            biased;
            _ = &mut self.cancelled => Err(HttpError::Cancelled),
            result = request => result,
        }
    }
}

impl Drop for Execution {
    fn drop(&mut self) {
        if let Ok(mut active) = self.registry.active.lock() {
            active.remove(&self.id);
        }
    }
}

#[cfg(test)]
mod tests {
    use std::future::{pending, ready};

    use super::*;
    use req::http::{Authentication, ExecutionSettings, HttpEngine, RequestBody, RequestInput};
    use tokio::{
        io::{AsyncReadExt, AsyncWriteExt},
        net::TcpListener,
    };

    #[tokio::test]
    async fn cancels_only_the_selected_execution_and_releases_its_slot() {
        let executions = Executions::default();
        let id = Uuid::from_u128(1);
        let first = executions.register(id).unwrap();
        let second = executions.register(Uuid::from_u128(2)).unwrap();
        assert!(matches!(executions.register(id), Err(HttpError::Native)));
        let work = tokio::spawn(first.run(pending::<Result<(), HttpError>>()));
        assert!(executions.cancel(id).unwrap());
        assert_eq!(work.await.unwrap(), Err(HttpError::Cancelled));
        assert_eq!(second.run(ready(Ok(42))).await, Ok(42));
        assert!(!executions.cancel(id).unwrap());
        assert!(executions.register(id).is_ok());
    }

    #[test]
    fn bounds_concurrency_and_releases_dropped_registrations() {
        let executions = Executions::default();
        let mut active: Vec<_> = (0..MAX_ACTIVE)
            .map(|index| executions.register(Uuid::from_u128(index as u128)).unwrap())
            .collect();
        let next = Uuid::from_u128(u128::MAX);
        assert!(matches!(executions.register(next), Err(HttpError::Busy)));
        active.pop();
        assert!(executions.register(next).is_ok());
    }

    #[tokio::test]
    async fn cancels_a_native_request_waiting_for_its_body() {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let url = format!("http://{}/", listener.local_addr().unwrap());
        let (received, started) = oneshot::channel();
        let server = tokio::spawn(async move {
            let (mut socket, _) = listener.accept().await.unwrap();
            let mut buffer = [0; 1024];
            let read = socket.read(&mut buffer).await.unwrap();
            assert!(read > 0);
            socket
                .write_all(b"HTTP/1.1 200 OK\r\nContent-Length: 1\r\n\r\n")
                .await
                .unwrap();
            received.send(()).unwrap();
            pending::<()>().await;
        });
        let executions = Executions::default();
        let id = Uuid::from_u128(1);
        let execution = executions.register(id).unwrap();
        let task = tokio::spawn(async move {
            let engine = HttpEngine::new().unwrap();
            execution
                .run(engine.execute(RequestInput {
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
                }))
                .await
        });
        started.await.unwrap();
        assert_eq!(executions.cancel(id), Ok(true));
        assert!(matches!(task.await.unwrap(), Err(HttpError::Cancelled)));
        server.abort();
    }
}
