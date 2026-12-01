use req::storage::{Database, EnvironmentChange, EnvironmentState, StoreResult, VariableChange};
use tauri::State;

#[tauri::command]
pub async fn environment_state(
    database: State<'_, Database>,
    workspace_id: String,
) -> StoreResult<EnvironmentState> {
    database
        .execute(move |store| store.environments(&workspace_id))
        .await
}

#[tauri::command]
pub async fn change_environment(
    database: State<'_, Database>,
    workspace_id: String,
    change: EnvironmentChange,
) -> StoreResult<EnvironmentState> {
    database
        .execute(move |store| {
            store.change_environment(&workspace_id, change)?;
            let _ = store.cleanup_credentials();
            store.environments(&workspace_id)
        })
        .await
}

#[tauri::command]
pub async fn change_variable(
    database: State<'_, Database>,
    workspace_id: String,
    change: VariableChange,
) -> StoreResult<EnvironmentState> {
    database
        .execute(move |store| match change {
            VariableChange::Save { input, secret } => {
                store.save_variable(&workspace_id, input, secret)
            }
            VariableChange::Delete { id } => {
                store.delete_variable(&workspace_id, &id)?;
                let _ = store.cleanup_credentials();
                store.environments(&workspace_id)
            }
        })
        .await
}

#[tauri::command]
pub async fn reveal_variable(
    database: State<'_, Database>,
    workspace_id: String,
    id: String,
) -> StoreResult<String> {
    database
        .execute(move |store| store.reveal_variable(&workspace_id, &id))
        .await
}

#[tauri::command]
pub async fn retry_credential_cleanup(database: State<'_, Database>) -> StoreResult<bool> {
    database.execute(|store| store.cleanup_credentials()).await
}
