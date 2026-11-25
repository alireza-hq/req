CREATE TABLE history (
    id TEXT PRIMARY KEY NOT NULL,
    workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    request_id TEXT REFERENCES requests(id) ON DELETE SET NULL,
    method TEXT NOT NULL,
    url TEXT NOT NULL,
    executed_at INTEGER NOT NULL,
    outcome TEXT NOT NULL CHECK (outcome IN ('completed', 'failed', 'cancelled')),
    status INTEGER CHECK (status IS NULL OR status BETWEEN 100 AND 999),
    duration_ms REAL NOT NULL CHECK (duration_ms >= 0),
    decoded_bytes INTEGER CHECK (decoded_bytes IS NULL OR decoded_bytes >= 0),
    error_category TEXT
) STRICT;

CREATE INDEX history_by_workspace ON history(workspace_id, executed_at DESC, id DESC);
CREATE INDEX history_by_request ON history(request_id);

CREATE TRIGGER folders_no_cycle_insert BEFORE INSERT ON folders
WHEN NEW.parent_id IS NOT NULL
BEGIN
    SELECT RAISE(ABORT, 'cyclic folder')
    WHERE NEW.id IN (
        WITH RECURSIVE ancestors(id) AS (
            SELECT NEW.parent_id
            UNION
            SELECT folders.parent_id FROM folders JOIN ancestors ON folders.id = ancestors.id
            WHERE folders.parent_id IS NOT NULL
        )
        SELECT id FROM ancestors
    );
END;

CREATE TRIGGER folders_no_cycle BEFORE UPDATE OF parent_id ON folders
WHEN NEW.parent_id IS NOT NULL
BEGIN
    SELECT RAISE(ABORT, 'cyclic folder')
    WHERE NEW.id IN (
        WITH RECURSIVE ancestors(id) AS (
            SELECT NEW.parent_id
            UNION
            SELECT folders.parent_id FROM folders JOIN ancestors ON folders.id = ancestors.id
            WHERE folders.parent_id IS NOT NULL
        )
        SELECT id FROM ancestors
    );
END;
