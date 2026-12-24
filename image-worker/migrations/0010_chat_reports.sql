CREATE TABLE IF NOT EXISTS chat_reports (
    id uuid PRIMARY KEY,
    room_id text NOT NULL CHECK (
        length(room_id) BETWEEN 5 AND 512 AND
        (room_id = 'global' OR room_id LIKE 'tag\_%' OR room_id LIKE 'dm\_%') AND
        room_id !~ '[[:cntrl:]/]'
    ),
    reporter_uid text NOT NULL CHECK (length(reporter_uid) BETWEEN 1 AND 256),
    reason text NOT NULL DEFAULT '' CHECK (length(reason) <= 1000),
    status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'reviewed')),
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    reviewed_at timestamptz,
    reviewed_by text CHECK (reviewed_by IS NULL OR length(reviewed_by) BETWEEN 1 AND 256)
);

CREATE UNIQUE INDEX IF NOT EXISTS chat_reports_open_reporter_room_idx
    ON chat_reports (reporter_uid, room_id)
    WHERE status = 'open';

CREATE INDEX IF NOT EXISTS chat_reports_status_created_idx
    ON chat_reports (status, created_at DESC, id DESC);

CREATE TABLE IF NOT EXISTS chat_report_audit (
    id uuid PRIMARY KEY,
    admin_uid text NOT NULL CHECK (length(admin_uid) BETWEEN 1 AND 256),
    report_id uuid NOT NULL REFERENCES chat_reports(id),
    action text NOT NULL CHECK (action IN ('report_opened', 'report_reviewed')),
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS chat_report_audit_report_created_idx
    ON chat_report_audit (report_id, created_at DESC);

CREATE INDEX IF NOT EXISTS portal_chat_messages_created_cursor_idx
    ON portal_documents (collection_path, (COALESCE(data->>'createdAt', data->>'timestamp', '1970-01-01T00:00:00Z')::timestamptz), document_id)
    WHERE collection_path LIKE 'chats/%/messages';