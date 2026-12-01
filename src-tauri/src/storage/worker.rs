use std::path::PathBuf;

use tokio::sync::{mpsc, oneshot};

use super::{Store, StoreError, StoreResult};

type Job = Box<dyn FnOnce(&mut Option<Store>, Option<&std::path::Path>) + Send>;

#[derive(Clone)]
pub struct Database {
    queue: mpsc::Sender<Job>,
}

impl Database {
    pub fn new(path: Option<PathBuf>) -> Self {
        let (queue, mut worker) = mpsc::channel::<Job>(64);
        let _ = std::thread::Builder::new()
            .name("req-sqlite".into())
            .spawn(move || {
                let mut database = None;
                while let Some(job) = worker.blocking_recv() {
                    job(&mut database, path.as_deref());
                }
            });
        Self { queue }
    }

    pub async fn execute<T: Send + 'static>(
        &self,
        operation: impl FnOnce(&mut Store) -> StoreResult<T> + Send + 'static,
    ) -> StoreResult<T> {
        let (deliver, result) = oneshot::channel();
        self.queue
            .send(Box::new(move |store, path| {
                if deliver.is_closed() {
                    return;
                }
                let result = initialize(store, path).and_then(operation);
                let _ = deliver.send(result);
            }))
            .await
            .map_err(|_| StoreError::Unavailable)?;
        result.await.map_err(|_| StoreError::Unavailable)?
    }

    pub fn enqueue_history(&self, record: super::RecordExecution) {
        let _ = self.queue.try_send(Box::new(move |store, path| {
            let _ = initialize(store, path).and_then(|store| store.record_execution(record));
        }));
    }
}

fn initialize<'a>(
    store: &'a mut Option<Store>,
    path: Option<&std::path::Path>,
) -> StoreResult<&'a mut Store> {
    if store.is_none() {
        *store = Some(Store::open(path.ok_or(StoreError::Unavailable)?)?);
    }
    store.as_mut().ok_or(StoreError::Unavailable)
}
