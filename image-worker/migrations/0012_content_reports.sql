CREATE TABLE IF NOT EXISTS content_reports (
    id uuid PRIMARY KEY,
    target_type text NOT NULL CHECK (target_type IN ('blog_post', 'blog_comment', 'gallery_photo')),
    target_id text NOT NULL CHECK (length(target_id) BETWEEN 1 AND 128),
    parent_id text CHECK (parent_id IS NULL OR length(parent_id) BETWEEN 1 AND 128),
    target_path text NOT NULL CHECK (length(target_path) BETWEEN 1 AND 1500),
    target_label text NOT NULL CHECK (length(target_label) BETWEEN 1 AND 120),
    snapshot jsonb NOT NULL,
    reporter_uid text NOT NULL CHECK (length(reporter_uid) BETWEEN 1 AND 256),
    reason text NOT NULL DEFAULT '' CHECK (length(reason) <= 1000),
    status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'reviewed')),
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    reviewed_at timestamptz,
    reviewed_by text CHECK (reviewed_by IS NULL OR length(reviewed_by) BETWEEN 1 AND 256),
    CHECK ((target_type = 'blog_comment' AND parent_id IS NOT NULL) OR
           (target_type <> 'blog_comment' AND parent_id IS NULL))
);

CREATE UNIQUE INDEX IF NOT EXISTS content_reports_open_reporter_target_idx
    ON content_reports (reporter_uid, target_path)
    WHERE status = 'open';

CREATE INDEX IF NOT EXISTS content_reports_status_created_idx
    ON content_reports (status, created_at DESC, id DESC);

CREATE TABLE IF NOT EXISTS content_report_audit (
    id uuid PRIMARY KEY,
    admin_uid text NOT NULL CHECK (length(admin_uid) BETWEEN 1 AND 256),
    report_id uuid NOT NULL,
    action text NOT NULL CHECK (action IN ('report_opened', 'report_reviewed', 'report_deleted')),
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS content_report_audit_report_created_idx
    ON content_report_audit (report_id, created_at DESC);