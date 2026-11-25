use req::storage::{
    Database, HistoryEntry, Preferences, RequestData, StoreResult, TreeChange, TreeUpdate,
    WorkspaceChange, WorkspaceState,
};
use tauri::State;

#[tauri::command]
pub async fn initialize_storage(
    database: State<'_, Database>,
    legacy: Option<Preferences>,
) -> StoreResult<WorkspaceState> {
    database
        .execute(move |store| store.initialize(legacy))
        .await
}

#[tauri::command]
pub async fn workspace_change(
    database: State<'_, Database>,
    change: WorkspaceChange,
) -> StoreResult<WorkspaceState> {
    database
        .execute(move |store| store.change_workspace(change))
        .await
}

#[tauri::command]
pub async fn tree_change(
    database: State<'_, Database>,
    workspace_id: String,
    change: TreeChange,
) -> StoreResult<TreeUpdate> {
    database
        .execute(move |store| store.change_tree(&workspace_id, change))
        .await
}

#[tauri::command]
pub async fn load_saved_request(
    database: State<'_, Database>,
    workspace_id: String,
    id: String,
) -> StoreResult<RequestData> {
    database
        .execute(move |store| store.load_request(&workspace_id, &id))
        .await
}

#[tauri::command]
pub async fn list_history(
    database: State<'_, Database>,
    workspace_id: String,
) -> StoreResult<Vec<HistoryEntry>> {
    database
        .execute(move |store| store.history(&workspace_id))
        .await
}

#[tauri::command]
pub async fn remove_history(
    database: State<'_, Database>,
    workspace_id: String,
    id: Option<String>,
) -> StoreResult<Vec<HistoryEntry>> {
    database
        .execute(move |store| {
            store.delete_history(&workspace_id, id.as_deref())?;
            store.history(&workspace_id)
        })
        .await
}

#[tauri::command]
pub async fn save_preferences(
    database: State<'_, Database>,
    preferences: Preferences,
) -> StoreResult<()> {
    database
        .execute(move |store| store.save_preferences(&preferences))
        .await
}
