CREATE TABLE IF NOT EXISTS media_deletion_jobs (
    canonical_path text PRIMARY KEY CHECK (
        canonical_path ~ '^/(photo|media)/(profile|blog|chat|album|event|video|voucher|static|achievement)/[A-Za-z0-9-]+(\.(jpg|png|webp|gif|avif))?$'
    ),
    requested_by text NOT NULL CHECK (length(requested_by) BETWEEN 1 AND 256),
    deletion_scope text NOT NULL CHECK (deletion_scope IN ('global', 'orphan')),
    status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'completed')),
    attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
    last_error text,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    completed_at timestamptz
);

CREATE INDEX IF NOT EXISTS media_deletion_jobs_pending_idx
    ON media_deletion_jobs (updated_at)
    WHERE status = 'pending';

CREATE TABLE IF NOT EXISTS media_references (
    canonical_path text NOT NULL CHECK (
        canonical_path ~ '^/(photo|media)/(profile|blog|chat|album|event|video|voucher|static|achievement)/[A-Za-z0-9-]+(\.(jpg|png|webp|gif|avif))?$'
    ),
    document_path text NOT NULL REFERENCES portal_documents(document_path) ON DELETE CASCADE,
    updated_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (canonical_path, document_path)
);

CREATE INDEX IF NOT EXISTS media_references_document_idx
    ON media_references (document_path);

CREATE OR REPLACE FUNCTION sync_portal_media_references()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
    changed_path text;
BEGIN
    IF TG_OP <> 'INSERT' THEN
        DELETE FROM media_references WHERE document_path = OLD.document_path;
    END IF;

    IF TG_OP = 'DELETE' THEN
        RETURN OLD;
    END IF;

    FOR changed_path IN
        SELECT DISTINCT match[1]
        FROM regexp_matches(
            NEW.data::text,
            '(/(photo|media)/(profile|blog|chat|album|event|video|voucher|static|achievement)/[A-Za-z0-9-]+(\.(jpg|png|webp|gif|avif))?)',
            'g'
        ) AS match
    LOOP
        PERFORM pg_advisory_xact_lock(hashtextextended(changed_path, 0));
        IF EXISTS (
            SELECT 1 FROM media_deletion_jobs
            WHERE canonical_path = changed_path
        ) THEN
            RAISE EXCEPTION 'Media asset is pending deletion: %', changed_path
                USING ERRCODE = 'check_violation';
        END IF;

        INSERT INTO media_references (canonical_path, document_path, updated_at)
        VALUES (changed_path, NEW.document_path, now())
        ON CONFLICT (canonical_path, document_path)
        DO UPDATE SET updated_at = EXCLUDED.updated_at;
    END LOOP;

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS portal_documents_media_references ON portal_documents;
CREATE TRIGGER portal_documents_media_references
AFTER INSERT OR UPDATE OR DELETE ON portal_documents
FOR EACH ROW EXECUTE FUNCTION sync_portal_media_references();

INSERT INTO media_references (canonical_path, document_path)
SELECT DISTINCT match[1], document.document_path
FROM portal_documents AS document
CROSS JOIN LATERAL regexp_matches(
    document.data::text,
    '(/(photo|media)/(profile|blog|chat|album|event|video|voucher|static|achievement)/[A-Za-z0-9-]+(\.(jpg|png|webp|gif|avif))?)',
    'g'
) AS match
ON CONFLICT (canonical_path, document_path) DO NOTHING;

CREATE OR REPLACE FUNCTION begin_portal_media_deletion(
    requested_path text,
    requester_uid text,
    requested_scope text
)
RETURNS SETOF media_deletion_jobs
LANGUAGE plpgsql
AS $$
BEGIN
    PERFORM pg_advisory_xact_lock(hashtextextended(requested_path, 0));

    RETURN QUERY
    INSERT INTO media_deletion_jobs (canonical_path, requested_by, deletion_scope)
    VALUES (requested_path, requester_uid, requested_scope)
    ON CONFLICT (canonical_path) DO UPDATE
    SET deletion_scope = CASE
            WHEN EXCLUDED.deletion_scope = 'global' THEN 'global'
            ELSE media_deletion_jobs.deletion_scope
        END,
        updated_at = now(),
        last_error = NULL
    WHERE media_deletion_jobs.status = 'pending'
    RETURNING *;

    IF NOT FOUND THEN
        RETURN QUERY
        SELECT * FROM media_deletion_jobs WHERE canonical_path = requested_path;
    END IF;
END;
$$;
