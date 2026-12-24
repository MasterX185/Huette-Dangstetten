CREATE INDEX IF NOT EXISTS media_files_created_cursor_idx
    ON media_files (created_at DESC, id DESC)
    WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS media_files_size_cursor_idx
    ON media_files (file_size DESC, id DESC)
    WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS media_files_filename_cursor_idx
    ON media_files (lower(original_filename), id)
    WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS media_files_provider_created_idx
    ON media_files (storage_provider, created_at DESC)
    WHERE deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS legacy_media_inventory (
    id uuid NOT NULL UNIQUE,
    canonical_path text PRIMARY KEY CHECK (
        canonical_path ~ '^/(photo|media)/(profile|blog|chat|album|event|video|voucher|static|achievement)/[A-Za-z0-9-]+(\.(jpg|png|webp|gif|avif))?$'
    ),
    source_kind text NOT NULL CHECK (source_kind IN ('photo', 'release')),
    source_path text,
    release_asset_id bigint,
    original_filename text NOT NULL CHECK (length(original_filename) BETWEEN 1 AND 160),
    mime_type text NOT NULL CHECK (length(mime_type) BETWEEN 1 AND 160),
    file_size bigint NOT NULL CHECK (file_size >= 0),
    owner_uid text CHECK (owner_uid IS NULL OR length(owner_uid) <= 256),
    category text NOT NULL CHECK (category IN ('profile', 'blog', 'achievement', 'voucher', 'static', 'chat', 'album', 'event', 'video')),
    uploaded_at timestamptz,
    discovered_at timestamptz NOT NULL DEFAULT now(),
    deleted_at timestamptz,
    CHECK ((source_kind = 'photo' AND source_path IS NOT NULL AND release_asset_id IS NULL) OR
           (source_kind = 'release' AND source_path IS NULL AND release_asset_id IS NOT NULL))
);

CREATE INDEX IF NOT EXISTS legacy_media_created_cursor_idx
    ON legacy_media_inventory (discovered_at DESC, id DESC)
    WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS legacy_media_size_cursor_idx
    ON legacy_media_inventory (file_size DESC, id DESC)
    WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS legacy_media_filename_cursor_idx
    ON legacy_media_inventory (lower(original_filename), id)
    WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS legacy_media_category_provider_idx
    ON legacy_media_inventory (category, discovered_at DESC)
    WHERE deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS media_admin_audit (
    id uuid PRIMARY KEY,
    admin_uid text NOT NULL CHECK (length(admin_uid) BETWEEN 1 AND 256),
    action text NOT NULL CHECK (action IN ('preview', 'reference_removed', 'delete_requested', 'delete_completed', 'delete_failed', 'deletion_retried', 'inventory_synced')),
    media_id uuid,
    canonical_path text NOT NULL CHECK (length(canonical_path) BETWEEN 1 AND 1500),
    original_filename text NOT NULL CHECK (length(original_filename) BETWEEN 1 AND 160),
    source_feature text NOT NULL CHECK (length(source_feature) BETWEEN 1 AND 40),
    result text NOT NULL CHECK (length(result) BETWEEN 1 AND 40),
    reason text CHECK (reason IS NULL OR length(reason) <= 500),
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS media_admin_audit_created_idx
    ON media_admin_audit (created_at DESC);

CREATE INDEX IF NOT EXISTS media_admin_audit_media_idx
    ON media_admin_audit (media_id, created_at DESC);