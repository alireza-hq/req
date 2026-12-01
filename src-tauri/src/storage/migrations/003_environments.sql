CREATE TABLE environments (
    id TEXT PRIMARY KEY NOT NULL,
    workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    name TEXT NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 80),
    position INTEGER NOT NULL CHECK (position >= 0),
    UNIQUE (workspace_id, id)
) STRICT;

CREATE INDEX environments_by_workspace ON environments(workspace_id, position, id);

CREATE TABLE active_environments (
    workspace_id TEXT PRIMARY KEY NOT NULL,
    environment_id TEXT NOT NULL,
    FOREIGN KEY (workspace_id, environment_id) REFERENCES environments(workspace_id, id)
      ON DELETE CASCADE
) STRICT;

CREATE TABLE variables (
    id TEXT PRIMARY KEY NOT NULL,
    workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    collection_id TEXT REFERENCES collections(id) ON DELETE CASCADE,
    environment_id TEXT,
    name TEXT NOT NULL,
    value TEXT,
    description TEXT,
    enabled INTEGER NOT NULL CHECK (enabled IN (0, 1)),
    secret INTEGER NOT NULL CHECK (secret IN (0, 1)),
    position INTEGER NOT NULL CHECK (position >= 0),
    CHECK (collection_id IS NULL OR environment_id IS NULL),
    CHECK ((secret = 0 AND value IS NOT NULL) OR (secret = 1 AND value IS NULL)),
    FOREIGN KEY (workspace_id, environment_id) REFERENCES environments(workspace_id, id)
      ON DELETE CASCADE
) STRICT;

CREATE UNIQUE INDEX variable_scope_name ON variables(
    workspace_id, ifnull(collection_id, ''), ifnull(environment_id, ''), name
);

CREATE TABLE auth_profiles (
    kind TEXT NOT NULL CHECK (kind IN ('collection', 'folder')),
    owner_id TEXT NOT NULL,
    configuration TEXT NOT NULL CHECK (json_valid(configuration)),
    PRIMARY KEY (kind, owner_id)
) STRICT;

CREATE TABLE vault_instance (
    singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
    id TEXT NOT NULL
) STRICT;
INSERT INTO vault_instance VALUES (1, lower(hex(randomblob(16))));

CREATE TABLE credential_refs (
    workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    kind TEXT NOT NULL CHECK (kind IN ('variable', 'collection', 'folder', 'request')),
    owner_id TEXT NOT NULL,
    slot TEXT NOT NULL,
    target TEXT UNIQUE NOT NULL,
    PRIMARY KEY (workspace_id, kind, owner_id, slot)
) STRICT;

CREATE INDEX credential_owner ON credential_refs(kind, owner_id);

CREATE TABLE credential_cleanup (
    target TEXT PRIMARY KEY NOT NULL,
    ready_at INTEGER NOT NULL DEFAULT 0
) STRICT;

CREATE TRIGGER retired_credential AFTER DELETE ON credential_refs BEGIN
    INSERT OR IGNORE INTO credential_cleanup(target) VALUES (OLD.target);
END;

CREATE TRIGGER deleted_variable AFTER DELETE ON variables BEGIN
    DELETE FROM credential_refs WHERE kind = 'variable' AND owner_id = OLD.id;
END;

CREATE TRIGGER deleted_collection AFTER DELETE ON collections BEGIN
    DELETE FROM auth_profiles WHERE kind = 'collection' AND owner_id = OLD.id;
    DELETE FROM credential_refs WHERE kind = 'collection' AND owner_id = OLD.id;
END;

CREATE TRIGGER deleted_folder AFTER DELETE ON folders BEGIN
    DELETE FROM auth_profiles WHERE kind = 'folder' AND owner_id = OLD.id;
    DELETE FROM credential_refs WHERE kind = 'folder' AND owner_id = OLD.id;
END;

CREATE TRIGGER deleted_request AFTER DELETE ON requests BEGIN
    DELETE FROM credential_refs WHERE kind = 'request' AND owner_id = OLD.id;
END;
