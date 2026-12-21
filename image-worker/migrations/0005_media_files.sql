CREATE TABLE IF NOT EXISTS media_files (
    id uuid PRIMARY KEY,
    storage_provider text NOT NULL CHECK (storage_provider IN ('neon', 'r2')),
    object_key text NOT NULL CHECK (length(object_key) BETWEEN 1 AND 1024),
    original_filename text NOT NULL CHECK (length(original_filename) BETWEEN 1 AND 160),
    mime_type text NOT NULL CHECK (length(mime_type) BETWEEN 1 AND 255),
    file_size bigint NOT NULL CHECK (file_size >= 0),
    checksum_sha256 text NOT NULL CHECK (checksum_sha256 ~ '^[0-9a-f]{64}$'),
    owner_uid text,
    category text NOT NULL CHECK (category IN ('profile', 'blog', 'achievement', 'voucher', 'static', 'chat', 'album', 'event', 'video')),
    legacy_path text NOT NULL UNIQUE CHECK (length(legacy_path) BETWEEN 1 AND 1500),
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    deleted_at timestamptz,
    UNIQUE (storage_provider, object_key)
);

ALTER TABLE media_files ADD COLUMN IF NOT EXISTS deleted_at timestamptz;

CREATE INDEX IF NOT EXISTS media_files_category_created_idx
    ON media_files (category, created_at DESC);

CREATE INDEX IF NOT EXISTS media_files_owner_uid_idx
    ON media_files (owner_uid) WHERE owner_uid IS NOT NULL;