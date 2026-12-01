use super::*;

fn reference(kind: NodeKind, id: &str) -> NodeRef {
    NodeRef {
        kind,
        id: id.into(),
    }
}
fn destination(collection: &str, folder: Option<&str>) -> Destination {
    Destination {
        collection_id: collection.into(),
        folder_id: folder.map(str::to_owned),
    }
}
fn make_collection(db: &mut Store, workspace: &str, name: &str) -> String {
    db.change_tree(
        workspace,
        TreeChange::CreateCollection {
            name: name.into(),
            description: None,
        },
    )
    .unwrap()
    .id
    .unwrap()
}
fn make_folder(db: &mut Store, workspace: &str, target: Destination, name: &str) -> String {
    db.change_tree(
        workspace,
        TreeChange::CreateFolder {
            name: name.into(),
            description: None,
            destination: target,
        },
    )
    .unwrap()
    .id
    .unwrap()
}
fn field(id: &str, name: &str, value: &str, session_only: bool, enabled: bool) -> RequestField {
    RequestField {
        id: id.into(),
        name: name.into(),
        value: value.into(),
        enabled,
        session_only,
    }
}
fn draft() -> RequestData {
    RequestData {
        id: new_id(),
        name: "Fixture request".into(),
        description: Some("Test metadata".into()),
        method: "PROPFIND".into(),
        url: "https://fixture:sample@example.test/path?q=1&token=fixture-token#fixture-fragment"
            .into(),
        configuration: RequestConfiguration {
            headers: vec![
                field("a", "Authorization", "fixture-auth", false, true),
                field("b", "X-API-Key", "fixture-key", false, true),
                field("c", "Cookie", "fixture-cookie", false, false),
                field("d", "X-Trace", "fixture-trace", false, true),
                field("e", "X-Trace", "second", false, false),
            ],
            params: vec![
                field("a", "q", "fixture-query", true, true),
                field("b", "q", "second", false, false),
            ],
            body: SavedBody {
                format: BodyFormat::Text,
                content: "fixture-body".into(),
            },
            auth: SavedAuth::Basic {
                username: String::new(),
                template: None,
            },
            execution: Some(Preferences::default().execution),
            keep_body: false,
            url_session_only: false,
        },
    }
}
fn add_request(db: &mut Store, workspace: &str, target: Destination, request: RequestData) {
    db.change_tree(
        workspace,
        TreeChange::SaveRequest {
            request: Box::new(request),
            destination: Some(target),
        },
    )
    .unwrap();
}

#[test]
fn preferences_migrate_once_and_workspaces_remain_isolated() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("req.sqlite3");
    let mut db = Store::open(&path).unwrap();
    let legacy = Preferences {
        theme: "light".into(),
        sidebar_width: 317,
        ..Preferences::default()
    };
    let first = db.initialize(Some(legacy.clone())).unwrap();
    assert_eq!(first.preferences, legacy);
    assert!(!first.tree.requests.is_empty());
    assert!(matches!(
        db.change_workspace(WorkspaceChange::Delete {
            id: first.active_id.clone()
        }),
        Err(StoreError::LastWorkspace)
    ));
    let changed = db
        .change_workspace(WorkspaceChange::Create {
            name: "Independent".into(),
            description: None,
        })
        .unwrap();
    let second = changed.workspaces.last().unwrap().id.clone();
    let state = db
        .change_workspace(WorkspaceChange::Select { id: second.clone() })
        .unwrap();
    assert!(state.tree.collections.is_empty());
    assert!(matches!(
        db.load_request(&second, &first.tree.requests[0].entry.id),
        Err(StoreError::NotFound)
    ));
    assert!(matches!(
        db.change_workspace(WorkspaceChange::Select { id: "bad".into() }),
        Err(StoreError::InvalidInput { .. })
    ));
    db.change_workspace(WorkspaceChange::Rename {
        id: second.clone(),
        name: "Renamed".into(),
    })
    .unwrap();
    drop(db);
    let mut db = Store::open(&path).unwrap();
    let reopened = db.initialize(Some(Preferences::default())).unwrap();
    assert_eq!(reopened.active_id, second);
    assert_eq!(reopened.preferences, legacy);
    assert!(
        reopened
            .workspaces
            .iter()
            .any(|record| record.name == "Renamed")
    );
    let deleted = db
        .change_workspace(WorkspaceChange::Delete { id: second })
        .unwrap();
    assert_eq!(deleted.active_id, first.active_id);
}

#[test]
fn persists_order_and_nested_moves_and_rolls_back_invalid_changes() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("req.sqlite3");
    let mut db = Store::open(&path).unwrap();
    let workspace = db.initialize(None).unwrap().active_id;
    let source = make_collection(&mut db, &workspace, "Source");
    let target = make_collection(&mut db, &workspace, "Target");
    let parent = make_folder(&mut db, &workspace, destination(&source, None), "Parent");
    let child = make_folder(
        &mut db,
        &workspace,
        destination(&source, Some(&parent)),
        "Child",
    );
    let sibling = make_folder(&mut db, &workspace, destination(&target, None), "Sibling");
    let draft = draft();
    let id = draft.id.clone();
    add_request(
        &mut db,
        &workspace,
        destination(&source, Some(&child)),
        draft,
    );
    assert!(matches!(
        db.change_tree(
            &workspace,
            TreeChange::Move {
                node: reference(NodeKind::Folder, &parent),
                destination: destination(&source, Some(&child)),
                index: 0,
            }
        ),
        Err(StoreError::InvalidMove)
    ));
    assert!(matches!(
        db.change_tree(
            &workspace,
            TreeChange::Move {
                node: reference(NodeKind::Folder, &parent),
                destination: destination(&target, Some(&child)),
                index: 0,
            }
        ),
        Err(StoreError::InvalidMove)
    ));
    assert!(matches!(
        db.change_tree(
            &workspace,
            TreeChange::Move {
                node: reference(NodeKind::Folder, &parent),
                destination: destination(&target, None),
                index: 10,
            }
        ),
        Err(StoreError::InvalidMove)
    ));
    assert_eq!(
        db.tree_for(&workspace)
            .unwrap()
            .folders
            .iter()
            .find(|f| f.entry.id == parent)
            .unwrap()
            .collection_id,
        source
    );
    db.change_tree(
        &workspace,
        TreeChange::Move {
            node: reference(NodeKind::Folder, &parent),
            destination: destination(&target, None),
            index: 0,
        },
    )
    .unwrap();
    db.change_tree(
        &workspace,
        TreeChange::Move {
            node: reference(NodeKind::Request, &id),
            destination: destination(&target, None),
            index: 1,
        },
    )
    .unwrap();
    drop(db);
    let mut db = Store::open(&path).unwrap();
    let tree = db.initialize(None).unwrap().tree;
    assert_eq!(
        tree.folders
            .iter()
            .find(|f| f.entry.id == child)
            .unwrap()
            .parent_id
            .as_deref(),
        Some(parent.as_str())
    );
    assert_eq!(
        tree.folders
            .iter()
            .find(|f| f.entry.id == sibling)
            .unwrap()
            .entry
            .position,
        2
    );
    let request = tree.requests.iter().find(|r| r.entry.id == id).unwrap();
    assert_eq!(request.destination, destination(&target, None));
    assert_eq!(request.entry.position, 1);
    let copy = db
        .change_tree(
            &workspace,
            TreeChange::Duplicate {
                node: reference(NodeKind::Collection, &target),
            },
        )
        .unwrap();
    let copy_id = copy.id.unwrap();
    assert_eq!(
        copy.tree
            .folders
            .iter()
            .filter(|f| f.collection_id == copy_id)
            .count(),
        3
    );
    assert!(
        copy.tree
            .requests
            .iter()
            .any(|r| r.destination.collection_id == copy_id && r.entry.id != id)
    );
    let duplicate = db
        .change_tree(
            &workspace,
            TreeChange::Duplicate {
                node: reference(NodeKind::Request, &id),
            },
        )
        .unwrap();
    assert_ne!(duplicate.id.as_deref(), Some(id.as_str()));
    db.change_tree(
        &workspace,
        TreeChange::Rename {
            node: reference(NodeKind::Folder, &parent),
            name: "Renamed".into(),
        },
    )
    .unwrap();
    let deleted = db
        .change_tree(
            &workspace,
            TreeChange::Delete {
                node: reference(NodeKind::Folder, &parent),
            },
        )
        .unwrap();
    assert!(!deleted.tree.folders.iter().any(|f| f.entry.id == child));
    assert!(deleted.tree.requests.iter().any(|r| r.entry.id == id));
}

#[test]
fn scrubs_credentials_before_writing_and_retains_ordered_draft_options() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("req.sqlite3");
    let mut db = Store::open(&path).unwrap();
    let workspace = db.initialize(None).unwrap().active_id;
    let collection = make_collection(&mut db, &workspace, "Privacy");
    let request = draft();
    let id = request.id.clone();
    add_request(&mut db, &workspace, destination(&collection, None), request);
    let stored = db.load_request(&workspace, &id).unwrap();
    assert_eq!(stored.url, "https://example.test/path?q=1");
    assert!(stored.configuration.body.content.is_empty());
    assert_eq!(stored.configuration.params[0].value, "");
    assert!(!stored.configuration.params[1].enabled);
    assert_eq!(
        stored
            .configuration
            .headers
            .iter()
            .map(|h| h.value.as_str())
            .collect::<Vec<_>>(),
        ["", "", "", "fixture-trace", "second"]
    );
    assert!(
        stored.configuration.headers[..3]
            .iter()
            .all(|h| h.session_only)
    );
    let raw: String = db
        .connection
        .query_row(
            "SELECT configuration FROM requests WHERE id = ?1",
            [&id],
            |r| r.get(0),
        )
        .unwrap();
    for forbidden in [
        "fixture-auth",
        "fixture-key",
        "fixture-cookie",
        "fixture-body",
        "fixture-query",
    ] {
        assert!(!raw.contains(forbidden));
    }
    let mut edited = stored;
    edited.configuration.keep_body = true;
    edited.configuration.body.content = "permitted text".into();
    db.change_tree(
        &workspace,
        TreeChange::SaveRequest {
            request: Box::new(edited),
            destination: None,
        },
    )
    .unwrap();
    assert_eq!(
        db.load_request(&workspace, &id)
            .unwrap()
            .configuration
            .body
            .content,
        "permitted text"
    );
}

#[test]
fn history_is_sanitized_retentive_and_outlives_deleted_requests() {
    let dir = tempfile::tempdir().unwrap();
    let mut db = Store::open(&dir.path().join("req.sqlite3")).unwrap();
    let initial = db.initialize(None).unwrap();
    let workspace = initial.active_id;
    let request = initial.tree.requests[0].entry.id.clone();
    for index in 0..1002 {
        db.record_execution(RecordExecution {
            scope: ExecutionScope {
                workspace_id: workspace.clone(),
                request_id: Some(request.clone()),
                hide_url: index == 1000,
            },
            method: "GET".into(),
            origin: "https://fixture:sample@example.test:8443/private?secret=value#fragment".into(),
            executed_at: index,
            duration_ms: 8.5,
            outcome: if index == 1001 {
                HistoryOutcome::Failed(crate::http::HttpError::Timeout)
            } else {
                HistoryOutcome::Cancelled
            },
        })
        .unwrap();
    }
    let entries = db.history(&workspace).unwrap();
    assert_eq!(entries.len(), 1000);
    assert_eq!(entries[0].url, "https://example.test:8443");
    assert_eq!(entries[0].error_category.as_deref(), Some("timeout"));
    assert_eq!(entries[1].url, "");
    assert_eq!(entries[999].executed_at, 2);
    db.change_tree(
        &workspace,
        TreeChange::Delete {
            node: reference(NodeKind::Request, &request),
        },
    )
    .unwrap();
    assert!(
        db.history(&workspace)
            .unwrap()
            .iter()
            .all(|entry| entry.request_id.is_none())
    );
    db.delete_history(&workspace, Some(&entries[0].id)).unwrap();
    assert_eq!(db.history(&workspace).unwrap().len(), 999);
    db.delete_history(&workspace, None).unwrap();
    assert!(db.history(&workspace).unwrap().is_empty());
}
