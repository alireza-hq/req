use req::storage::{
    AuthProfile, Database, EnvironmentChange, EnvironmentState, ExecutionContext, ExecutionScope,
    NodeRef, RequestPreview, RequestSecret, SavedAuth, SecretChange, StoreResult, VariableChange,
};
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

#[tauri::command]
pub async fn request_preview(
    database: State<'_, Database>,
    scope: ExecutionScope,
    context: ExecutionContext,
    url: String,
) -> StoreResult<RequestPreview> {
    database
        .execute(move |store| store.request_preview(&scope, &context, &url))
        .await
}

#[tauri::command]
pub async fn auth_profile(
    database: State<'_, Database>,
    workspace_id: String,
    node: NodeRef,
) -> StoreResult<AuthProfile> {
    database
        .execute(move |store| store.auth_profile(&workspace_id, &node))
        .await
}

#[tauri::command]
pub async fn save_auth_profile(
    database: State<'_, Database>,
    workspace_id: String,
    node: NodeRef,
    auth: SavedAuth,
    secret: SecretChange,
) -> StoreResult<AuthProfile> {
    database
        .execute(move |store| store.save_auth_profile(&workspace_id, &node, auth, secret))
        .await
}

#[tauri::command]
pub async fn save_request_secret(
    database: State<'_, Database>,
    workspace_id: String,
    id: String,
    field: RequestSecret,
    secret: SecretChange,
) -> StoreResult<Vec<String>> {
    database
        .execute(move |store| store.save_request_secret(&workspace_id, &id, field, secret))
        .await
}
