use rusqlite::{Connection, OptionalExtension, Row, TransactionBehavior, params};

use super::{
    Destination, Folder, NodeKind, NodeRef, RequestData, SavedRequest, Store, StoreError,
    StoreResult, Tree, TreeChange, TreeUpdate, new_id, now_ms, privacy::sanitize,
    require_workspace, validate_description, validate_id, validate_name, workspaces::entry,
};

const MAX_FOLDER_DEPTH: usize = 64;

fn rows<T>(
    database: &Connection,
    sql: &str,
    scope: &str,
    map: impl FnMut(&Row<'_>) -> rusqlite::Result<T>,
) -> StoreResult<Vec<T>> {
    Ok(database
        .prepare(sql)?
        .query_map([scope], map)?
        .collect::<rusqlite::Result<Vec<_>>>()?)
}

fn tree(database: &Connection, workspace: &str) -> StoreResult<Tree> {
    Ok(Tree {
        workspace_id: workspace.into(),
        collections: rows(database,
            "SELECT id, name, description, position, created_at, modified_at
             FROM collections WHERE workspace_id = ?1 ORDER BY position, id", workspace, entry)?,
        folders: rows(database,
            "SELECT f.id, f.name, f.description, f.position, f.created_at, f.modified_at, f.collection_id, f.parent_id
             FROM folders f JOIN collections c ON c.id = f.collection_id
             WHERE c.workspace_id = ?1 ORDER BY f.position, f.id", workspace, |row| {
                Ok(Folder { entry: entry(row)?, collection_id: row.get(6)?, parent_id: row.get(7)? })
            })?,
        requests: rows(database,
            "SELECT r.id, r.name, r.description, r.position, r.created_at, r.modified_at, r.collection_id, r.folder_id, r.method
             FROM requests r JOIN collections c ON c.id = r.collection_id
             WHERE c.workspace_id = ?1 ORDER BY r.position, r.id", workspace, |row| {
                Ok(SavedRequest {
                    entry: entry(row)?, destination: Destination { collection_id: row.get(6)?, folder_id: row.get(7)? },
                    method: row.get(8)?,
                })
            })?,
    })
}

pub(super) struct Located {
    pub(super) name: String,
    description: Option<String>,
    pub(super) parent: Option<Destination>,
}

pub(super) fn locate(
    database: &Connection,
    workspace: &str,
    node: &NodeRef,
) -> StoreResult<Located> {
    validate_id(&node.id)?;
    let sql = match node.kind {
        NodeKind::Collection => {
            "SELECT name, description, NULL, NULL FROM collections WHERE id = ?1 AND workspace_id = ?2"
        }
        NodeKind::Folder => {
            "SELECT f.name, f.description, f.collection_id, f.parent_id FROM folders f
            JOIN collections c ON c.id = f.collection_id WHERE f.id = ?1 AND c.workspace_id = ?2"
        }
        NodeKind::Request => {
            "SELECT r.name, r.description, r.collection_id, r.folder_id FROM requests r
            JOIN collections c ON c.id = r.collection_id WHERE r.id = ?1 AND c.workspace_id = ?2"
        }
    };
    Ok(database.query_row(sql, params![node.id, workspace], |row| {
        let collection: Option<String> = row.get(2)?;
        let folder = row.get(3)?;
        Ok(Located {
            name: row.get(0)?,
            description: row.get(1)?,
            parent: collection.map(|collection_id| Destination {
                collection_id,
                folder_id: folder,
            }),
        })
    })?)
}

pub(super) fn ancestors(
    database: &Connection,
    workspace: &str,
    destination: &Destination,
) -> StoreResult<Vec<String>> {
    locate(
        database,
        workspace,
        &NodeRef {
            kind: NodeKind::Collection,
            id: destination.collection_id.clone(),
        },
    )?;
    let Some(folder) = &destination.folder_id else {
        return Ok(Vec::new());
    };
    if locate(
        database,
        workspace,
        &NodeRef {
            kind: NodeKind::Folder,
            id: folder.clone(),
        },
    )?
    .parent
    .is_none_or(|parent| parent.collection_id != destination.collection_id)
    {
        return Err(StoreError::InvalidMove);
    }
    rows(
        database,
        "WITH RECURSIVE ancestors(id, parent_id, depth) AS (
           SELECT id, parent_id, 0 FROM folders WHERE id = ?1
           UNION ALL SELECT f.id, f.parent_id, a.depth + 1
               FROM folders f JOIN ancestors a ON f.id = a.parent_id WHERE a.depth < 64
         ) SELECT id FROM ancestors ORDER BY depth",
        folder,
        |row| row.get(0),
    )
}

fn siblings(database: &Connection, destination: &Destination) -> StoreResult<Vec<NodeRef>> {
    let mut statement = database.prepare(
        "SELECT id, kind FROM (
           SELECT id, position, 0 AS kind FROM folders WHERE collection_id = ?1 AND parent_id IS ?2
           UNION ALL
           SELECT id, position, 1 AS kind FROM requests WHERE collection_id = ?1 AND folder_id IS ?2
         ) ORDER BY position, kind, id",
    )?;
    Ok(statement
        .query_map(
            params![destination.collection_id, destination.folder_id],
            |row| {
                Ok(NodeRef {
                    id: row.get(0)?,
                    kind: if row.get::<_, i64>(1)? == 0 {
                        NodeKind::Folder
                    } else {
                        NodeKind::Request
                    },
                })
            },
        )?
        .collect::<rusqlite::Result<Vec<_>>>()?)
}

fn next_position(database: &Connection, destination: &Destination) -> StoreResult<i64> {
    Ok(database.query_row(
        "SELECT COALESCE(MAX(position) + 1, 0) FROM (
           SELECT position FROM folders WHERE collection_id = ?1 AND parent_id IS ?2
           UNION ALL SELECT position FROM requests WHERE collection_id = ?1 AND folder_id IS ?2
         )",
        params![destination.collection_id, destination.folder_id],
        |row| row.get(0),
    )?)
}

fn reorder(database: &Connection, nodes: &[NodeRef]) -> StoreResult<()> {
    for (position, node) in nodes.iter().enumerate() {
        let sql = match node.kind {
            NodeKind::Collection => return Err(StoreError::InvalidMove),
            NodeKind::Folder => {
                "UPDATE folders SET position = ?1, modified_at = ?2 WHERE id = ?3 AND position != ?1"
            }
            NodeKind::Request => {
                "UPDATE requests SET position = ?1, modified_at = ?2 WHERE id = ?3 AND position != ?1"
            }
        };
        database.execute(sql, params![position as i64, now_ms(), node.id])?;
    }
    Ok(())
}

pub(super) fn insert_collection(
    database: &Connection,
    workspace: &str,
    name: &str,
    description: Option<&str>,
) -> StoreResult<String> {
    let id = new_id();
    database.execute(
        "INSERT INTO collections
         SELECT ?1, ?2, ?3, ?4, COALESCE(MAX(position) + 1, 0), ?5, ?5 FROM collections WHERE workspace_id = ?2",
        params![id, workspace, name, description, now_ms()],
    )?;
    Ok(id)
}

pub(super) fn insert_folder(
    database: &Connection,
    destination: &Destination,
    name: &str,
    description: Option<&str>,
) -> StoreResult<String> {
    let id = new_id();
    database.execute(
        "INSERT INTO folders VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?7)",
        params![
            id,
            destination.collection_id,
            destination.folder_id,
            name,
            description,
            next_position(database, destination)?,
            now_ms()
        ],
    )?;
    Ok(id)
}

fn copy_name(name: &str) -> String {
    format!("{} copy", name.chars().take(75).collect::<String>())
}

fn duplicate_branch(
    database: &Connection,
    workspace: &str,
    node: &NodeRef,
    target: &Destination,
    root: bool,
) -> StoreResult<String> {
    let original = locate(database, workspace, node)?;
    let name = if root {
        copy_name(&original.name)
    } else {
        original.name
    };
    if node.kind == NodeKind::Request {
        let id = new_id();
        database.execute(
            "INSERT INTO requests SELECT ?1, ?2, ?3, ?4, description, method, url, configuration, ?5, ?6, ?6
             FROM requests WHERE id = ?7",
            params![id, target.collection_id, target.folder_id, name, next_position(database, target)?, now_ms(), node.id],
        )?;
        return Ok(id);
    }
    let source = original.parent.ok_or(StoreError::InvalidMove)?;
    let id = insert_folder(database, target, &name, original.description.as_deref())?;
    super::auth::clone_profile(database, node, &id)?;
    let branch = Destination {
        collection_id: source.collection_id,
        folder_id: Some(node.id.clone()),
    };
    let copy = Destination {
        collection_id: target.collection_id.clone(),
        folder_id: Some(id.clone()),
    };
    for child in siblings(database, &branch)? {
        duplicate_branch(database, workspace, &child, &copy, false)?;
    }
    Ok(id)
}

fn duplicate(database: &Connection, workspace: &str, node: &NodeRef) -> StoreResult<String> {
    let located = locate(database, workspace, node)?;
    if let Some(parent) = located.parent {
        return duplicate_branch(database, workspace, node, &parent, true);
    }
    let name = copy_name(&located.name);
    let collection = insert_collection(database, workspace, &name, located.description.as_deref())?;
    super::auth::clone_profile(database, node, &collection)?;
    for variable in super::environments::variables(database, workspace)? {
        if variable.scope
            == (super::VariableScope::Collection {
                id: node.id.clone(),
            })
        {
            database.execute(
                "INSERT INTO variables VALUES (?1, ?2, ?3, NULL, ?4, ?5, ?6, ?7, ?8, ?9)",
                params![
                    new_id(),
                    workspace,
                    collection,
                    variable.name,
                    variable.value,
                    variable.description,
                    variable.enabled,
                    variable.secret,
                    variable.position
                ],
            )?;
        }
    }
    let source = Destination {
        collection_id: node.id.clone(),
        folder_id: None,
    };
    let target = Destination {
        collection_id: collection.clone(),
        folder_id: None,
    };
    for child in siblings(database, &source)? {
        duplicate_branch(database, workspace, &child, &target, false)?;
    }
    Ok(collection)
}

// The same CTE updates a folder's descendants and their requests before deferred keys are checked.
const MOVE_REQUESTS: &str = "WITH RECURSIVE branch(id) AS (
        SELECT ?2 UNION SELECT f.id FROM folders f JOIN branch b ON f.parent_id = b.id
    ) UPDATE requests SET collection_id = ?1, modified_at = ?3 WHERE folder_id IN (SELECT id FROM branch)";
const MOVE_FOLDERS: &str = "WITH RECURSIVE branch(id) AS (
        SELECT ?2 UNION SELECT f.id FROM folders f JOIN branch b ON f.parent_id = b.id
    ) UPDATE folders SET collection_id = ?1, parent_id = CASE WHEN id = ?2 THEN ?3 ELSE parent_id END,
        modified_at = ?4 WHERE id IN (SELECT id FROM branch)";

fn move_node(
    database: &Connection,
    workspace: &str,
    node: &NodeRef,
    destination: &Destination,
    index: usize,
) -> StoreResult<()> {
    let origin = locate(database, workspace, node)?
        .parent
        .ok_or(StoreError::InvalidMove)?;
    let parents = ancestors(database, workspace, destination)?;
    if node.kind == NodeKind::Folder {
        if parents.contains(&node.id) {
            return Err(StoreError::InvalidMove);
        }
        let depth: u32 = database.query_row(
            "WITH RECURSIVE branch(id, depth) AS (
              SELECT ?1, 1 UNION ALL SELECT f.id, b.depth + 1 FROM folders f JOIN branch b ON f.parent_id = b.id
             ) SELECT MAX(depth) FROM branch", [&node.id], |row| row.get(0),
        )?;
        if parents.len() + depth as usize > MAX_FOLDER_DEPTH {
            return Err(StoreError::InvalidMove);
        }
    }
    let mut target = siblings(database, destination)?;
    target.retain(|sibling| sibling != node);
    if index > target.len() {
        return Err(StoreError::InvalidMove);
    }
    target.insert(index, node.clone());

    if &origin != destination {
        match node.kind {
            NodeKind::Folder => {
                if origin.collection_id != destination.collection_id {
                    database.execute(
                        MOVE_REQUESTS,
                        params![destination.collection_id, node.id, now_ms()],
                    )?;
                }
                database.execute(
                    MOVE_FOLDERS,
                    params![
                        destination.collection_id,
                        node.id,
                        destination.folder_id,
                        now_ms()
                    ],
                )?;
            }
            NodeKind::Request => {
                database.execute("UPDATE requests SET collection_id = ?1, folder_id = ?2, modified_at = ?3 WHERE id = ?4",
                    params![destination.collection_id, destination.folder_id, now_ms(), node.id])?;
            }
            NodeKind::Collection => return Err(StoreError::InvalidMove),
        }
        reorder(database, &siblings(database, &origin)?)?;
    }
    reorder(database, &target)
}

pub(super) fn save(
    database: &Connection,
    workspace: &str,
    mut request: RequestData,
    destination: Option<Destination>,
) -> StoreResult<String> {
    request.name = validate_name(&request.name)?.to_owned();
    validate_description(request.description.as_deref())?;
    sanitize(&mut request)?;
    let data = serde_json::to_string(&request.configuration).map_err(|_| StoreError::Storage)?;
    if let Some(destination) = destination {
        ancestors(database, workspace, &destination)?;
        database.execute(
            "INSERT INTO requests VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?10)",
            params![
                request.id,
                destination.collection_id,
                destination.folder_id,
                request.name,
                request.description,
                request.method,
                request.url,
                data,
                next_position(database, &destination)?,
                now_ms()
            ],
        )?;
    } else {
        locate(
            database,
            workspace,
            &NodeRef {
                kind: NodeKind::Request,
                id: request.id.clone(),
            },
        )?;
        database.execute(
            "UPDATE requests SET name = ?1, description = ?2, method = ?3, url = ?4, configuration = ?5, modified_at = ?6 WHERE id = ?7",
            params![request.name, request.description, request.method, request.url, data, now_ms(), request.id])?;
    }
    super::auth::prune_request_refs(database, workspace, &request.id, &request.configuration)?;
    Ok(request.id)
}

impl Store {
    pub(super) fn tree_for(&self, workspace: &str) -> StoreResult<Tree> {
        tree(&self.connection, workspace)
    }

    pub fn load_request(&self, workspace: &str, id: &str) -> StoreResult<RequestData> {
        require_workspace(&self.connection, workspace)?;
        validate_id(id)?;
        let (name, description, method, url, configuration): (String, Option<String>, String, String, String) =
            self.connection.query_row(
                "SELECT r.name, r.description, r.method, r.url, r.configuration FROM requests r
                 JOIN collections c ON c.id = r.collection_id WHERE r.id = ?1 AND c.workspace_id = ?2",
                params![id, workspace], |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?, row.get(3)?, row.get(4)?)),
            )?;
        Ok(RequestData {
            id: id.into(),
            name,
            description,
            method,
            url,
            configuration: serde_json::from_str(&configuration).map_err(|_| StoreError::Storage)?,
        })
    }

    pub fn change_tree(&mut self, workspace: &str, change: TreeChange) -> StoreResult<TreeUpdate> {
        let database = self
            .connection
            .transaction_with_behavior(TransactionBehavior::Immediate)?;
        require_workspace(&database, workspace)?;
        let id = match change {
            TreeChange::CreateCollection { name, description } => {
                validate_description(description.as_deref())?;
                Some(insert_collection(
                    &database,
                    workspace,
                    validate_name(&name)?,
                    description.as_deref(),
                )?)
            }
            TreeChange::CreateFolder {
                name,
                description,
                destination,
            } => {
                validate_description(description.as_deref())?;
                if ancestors(&database, workspace, &destination)?.len() >= MAX_FOLDER_DEPTH {
                    return Err(StoreError::InvalidMove);
                }
                Some(insert_folder(
                    &database,
                    &destination,
                    validate_name(&name)?,
                    description.as_deref(),
                )?)
            }
            TreeChange::Rename { node, name } => {
                locate(&database, workspace, &node)?;
                let sql = match node.kind {
                    NodeKind::Collection => {
                        "UPDATE collections SET name = ?1, modified_at = ?2 WHERE id = ?3"
                    }
                    NodeKind::Folder => {
                        "UPDATE folders SET name = ?1, modified_at = ?2 WHERE id = ?3"
                    }
                    NodeKind::Request => {
                        "UPDATE requests SET name = ?1, modified_at = ?2 WHERE id = ?3"
                    }
                };
                database.execute(sql, params![validate_name(&name)?, now_ms(), node.id])?;
                Some(node.id)
            }
            TreeChange::Delete { node } => {
                let located = locate(&database, workspace, &node)?;
                let sql = match node.kind {
                    NodeKind::Collection => "DELETE FROM collections WHERE id = ?1",
                    NodeKind::Folder => "DELETE FROM folders WHERE id = ?1",
                    NodeKind::Request => "DELETE FROM requests WHERE id = ?1",
                };
                database.execute(sql, [&node.id])?;
                if let Some(destination) = located.parent {
                    reorder(&database, &siblings(&database, &destination)?)?;
                }
                None
            }
            TreeChange::Duplicate { node } => Some(duplicate(&database, workspace, &node)?),
            TreeChange::Move {
                node,
                destination,
                index,
            } => {
                move_node(&database, workspace, &node, &destination, index)?;
                Some(node.id)
            }
            TreeChange::SaveRequest {
                request,
                destination,
            } => Some(save(&database, workspace, *request, destination)?),
        };
        let tree = tree(&database, workspace)?;
        database.commit()?;
        Ok(TreeUpdate { tree, id })
    }
}

pub(super) fn request_in_workspace(
    database: &Connection,
    workspace: &str,
    request: &str,
) -> StoreResult<bool> {
    validate_id(request)?;
    Ok(database.query_row(
        "SELECT r.id FROM requests r JOIN collections c ON c.id = r.collection_id WHERE r.id = ?1 AND c.workspace_id = ?2",
        params![request, workspace], |row| row.get::<_, String>(0),
    ).optional()?.is_some())
}
