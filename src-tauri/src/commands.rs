use req::http::{HttpEngine, HttpError, HttpResponse, RequestInput};
use serde::Serialize;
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
    execution_id: String,
    request: RequestInput,
    on_complete: Channel<ExecutionResult>,
) -> Result<(), HttpError> {
    let id = Uuid::parse_str(&execution_id).map_err(|_| HttpError::Native)?;
    let execution = state.executions.register(id)?;
    let engine = state.engine.clone();
    tauri::async_runtime::spawn(async move {
        let result = match execution.run(engine.execute(request)).await {
            Ok(response) => ExecutionResult::Completed {
                response: Box::new(response),
            },
            Err(HttpError::Cancelled) => ExecutionResult::Cancelled,
            Err(error) => ExecutionResult::Failed { error },
        };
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
