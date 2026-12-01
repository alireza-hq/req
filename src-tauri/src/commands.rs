use req::http::{HttpEngine, HttpError, HttpResponse, RequestInput};
use req::storage::{
    Database, ExecutionContext, ExecutionScope, HistoryOutcome, RecordExecution, history_origin,
    now_ms, safe_history_method,
};
use serde::Serialize;
use std::time::Instant;
use tauri::{State, ipc::Channel};
use uuid::Uuid;

use crate::executions::Executions;

pub struct HttpState {
    pub engine: HttpEngine,
    pub executions: Executions,
}

#[derive(Serialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum ExecutionResult {
    Completed { response: Box<HttpResponse> },
    Failed { error: HttpError },
    Cancelled,
}

#[tauri::command]
pub fn start_request(
    state: State<'_, HttpState>,
    database: State<'_, Database>,
    execution_id: String,
    request: RequestInput,
    scope: Option<ExecutionScope>,
    context: Option<ExecutionContext>,
    on_complete: Channel<ExecutionResult>,
) -> Result<(), HttpError> {
    let id = Uuid::parse_str(&execution_id).map_err(|_| HttpError::Native)?;
    let execution = state.executions.register(id)?;
    let engine = state.engine.clone();
    let database = database.inner().clone();
    let resolve_scope = scope.clone();
    let metadata = scope.map(|scope| {
        let origin = history_origin(&request.url, scope.hide_url);
        (
            scope,
            origin,
            safe_history_method(&request.method),
            now_ms(),
            Instant::now(),
        )
    });
    tauri::async_runtime::spawn(async move {
        let run = async {
            if let Some(scope) = resolve_scope {
                let context = context.unwrap_or_default();
                let (input, privacy) = database
                    .execute(move |store| Ok(store.resolve_request(request, &scope, &context)))
                    .await
                    .map_err(|_| HttpError::Native)??;
                engine.execute_protected(input, privacy).await
            } else {
                engine.execute(request).await
            }
        };
        let result = match execution.run(run).await {
            Ok(response) => ExecutionResult::Completed {
                response: Box::new(response),
            },
            Err(HttpError::Cancelled) => ExecutionResult::Cancelled,
            Err(error) => ExecutionResult::Failed { error },
        };
        if let Some((scope, origin, method, executed_at, started)) = metadata {
            let elapsed = started.elapsed().as_secs_f64() * 1000.0;
            let (outcome, duration_ms) = match &result {
                ExecutionResult::Completed { response } => (
                    HistoryOutcome::Completed {
                        status: response.status,
                        decoded_bytes: response.decoded_bytes,
                    },
                    response.elapsed_ms,
                ),
                ExecutionResult::Failed { error } => (HistoryOutcome::Failed(*error), elapsed),
                ExecutionResult::Cancelled => (HistoryOutcome::Cancelled, elapsed),
            };
            let record = RecordExecution {
                scope,
                origin,
                method,
                executed_at,
                outcome,
                duration_ms,
            };
            database.enqueue_history(record);
        }
        // The window may already have closed. Never log IPC errors or response data.
        let _ = on_complete.send(result);
    });
    Ok(())
}

#[tauri::command]
pub fn cancel_request(
    state: State<'_, HttpState>,
    execution_id: String,
) -> Result<bool, HttpError> {
    let id = Uuid::parse_str(&execution_id).map_err(|_| HttpError::Native)?;
    state.executions.cancel(id)
}
