CREATE TABLE workspaces (
    id TEXT PRIMARY KEY NOT NULL,
    name TEXT NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 80),
    description TEXT,
    position INTEGER NOT NULL CHECK (position >= 0),
    created_at INTEGER NOT NULL,
    modified_at INTEGER NOT NULL
) STRICT;

CREATE TABLE collections (
    id TEXT PRIMARY KEY NOT NULL,
    workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    name TEXT NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 80),
    description TEXT,
    position INTEGER NOT NULL CHECK (position >= 0),
    created_at INTEGER NOT NULL,
    modified_at INTEGER NOT NULL
) STRICT;

CREATE TABLE folders (
    id TEXT PRIMARY KEY NOT NULL,
    collection_id TEXT NOT NULL REFERENCES collections(id) ON DELETE CASCADE,
    parent_id TEXT,
    name TEXT NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 80),
    description TEXT,
    position INTEGER NOT NULL CHECK (position >= 0),
    created_at INTEGER NOT NULL,
    modified_at INTEGER NOT NULL,
    UNIQUE (id, collection_id),
    FOREIGN KEY (parent_id, collection_id) REFERENCES folders(id, collection_id)
      ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED
) STRICT;

CREATE TABLE requests (
    id TEXT PRIMARY KEY NOT NULL,
    collection_id TEXT NOT NULL REFERENCES collections(id) ON DELETE CASCADE,
    folder_id TEXT,
    name TEXT NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 80),
    description TEXT,
    method TEXT NOT NULL,
    url TEXT NOT NULL,
    configuration TEXT NOT NULL CHECK (json_valid(configuration)),
    position INTEGER NOT NULL CHECK (position >= 0),
    created_at INTEGER NOT NULL,
    modified_at INTEGER NOT NULL,
    FOREIGN KEY (folder_id, collection_id) REFERENCES folders(id, collection_id)
      ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED
) STRICT;

CREATE TABLE preferences (
    singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
    active_workspace TEXT REFERENCES workspaces(id) ON DELETE SET NULL,
    theme TEXT NOT NULL CHECK (theme IN ('light', 'dark')),
    sidebar_width INTEGER NOT NULL CHECK (sidebar_width BETWEEN 180 AND 390),
    request_percent INTEGER NOT NULL CHECK (request_percent BETWEEN 30 AND 70),
    timeout_ms INTEGER NOT NULL CHECK (timeout_ms BETWEEN 1 AND 600000),
    follow_redirects INTEGER NOT NULL CHECK (follow_redirects IN (0, 1)),
    max_redirects INTEGER NOT NULL CHECK (max_redirects BETWEEN 0 AND 30)
) STRICT;

CREATE INDEX collections_by_workspace ON collections(workspace_id, position);
CREATE INDEX folders_by_parent ON folders(collection_id, parent_id, position);
CREATE INDEX requests_by_folder ON requests(collection_id, folder_id, position);

INSERT INTO workspaces VALUES (
    '1d82870f-423f-4d0b-ac54-f63945eca801', 'Personal workspace', NULL, 0,
    CAST(unixepoch('subsec') * 1000 AS INTEGER), CAST(unixepoch('subsec') * 1000 AS INTEGER)
);

INSERT INTO collections VALUES (
    '1d82870f-423f-4d0b-ac54-f63945eca802', '1d82870f-423f-4d0b-ac54-f63945eca801',
    'Example API', NULL, 0, CAST(unixepoch('subsec') * 1000 AS INTEGER), CAST(unixepoch('subsec') * 1000 AS INTEGER)
);

INSERT INTO folders VALUES (
    '1d82870f-423f-4d0b-ac54-f63945eca803', '1d82870f-423f-4d0b-ac54-f63945eca802',
    NULL, 'Users', NULL, 0, CAST(unixepoch('subsec') * 1000 AS INTEGER), CAST(unixepoch('subsec') * 1000 AS INTEGER)
);

INSERT INTO requests VALUES
    ('1d82870f-423f-4d0b-ac54-f63945eca804', '1d82870f-423f-4d0b-ac54-f63945eca802',
     '1d82870f-423f-4d0b-ac54-f63945eca803', 'List users', NULL, 'GET', 'https://api.example.com/v1/users',
     '{"params":[{"id":"limit","name":"limit","value":"20","enabled":true},{"id":"include","name":"include","value":"profile","enabled":true}],"headers":[{"id":"accept","name":"Accept","value":"application/json","enabled":true}],"body":{"format":"none","content":""},"auth":{"kind":"none"}}',
     0, CAST(unixepoch('subsec') * 1000 AS INTEGER), CAST(unixepoch('subsec') * 1000 AS INTEGER)),
    ('1d82870f-423f-4d0b-ac54-f63945eca805', '1d82870f-423f-4d0b-ac54-f63945eca802',
     '1d82870f-423f-4d0b-ac54-f63945eca803', 'Create user', NULL, 'POST', 'https://api.example.com/v1/users',
     '{"params":[],"headers":[{"id":"content-type","name":"Content-Type","value":"application/json","enabled":true}],"body":{"format":"json","content":"{\n  \"name\": \"Ada\"\n}"},"auth":{"kind":"none"},"keepBody":true}',
     1, CAST(unixepoch('subsec') * 1000 AS INTEGER), CAST(unixepoch('subsec') * 1000 AS INTEGER)),
    ('1d82870f-423f-4d0b-ac54-f63945eca806', '1d82870f-423f-4d0b-ac54-f63945eca802',
     NULL, 'Health check', NULL, 'GET', 'https://api.example.com/health',
     '{"params":[],"headers":[],"body":{"format":"none","content":""},"auth":{"kind":"none"}}',
     1, CAST(unixepoch('subsec') * 1000 AS INTEGER), CAST(unixepoch('subsec') * 1000 AS INTEGER));
