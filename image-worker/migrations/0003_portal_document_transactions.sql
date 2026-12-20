CREATE TABLE IF NOT EXISTS portal_collection_versions (
    collection_path text PRIMARY KEY,
    revision bigint NOT NULL DEFAULT 0 CHECK (revision >= 0),
    updated_at timestamptz NOT NULL DEFAULT now(),
    CHECK (array_length(string_to_array(collection_path, '/'), 1) % 2 = 1)
);

CREATE OR REPLACE FUNCTION portal_bump_collection_version()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
    affected_collection text;
BEGIN
    affected_collection := CASE WHEN TG_OP = 'DELETE' THEN OLD.collection_path ELSE NEW.collection_path END;

    INSERT INTO portal_collection_versions (collection_path, revision)
    VALUES (affected_collection, 1)
    ON CONFLICT (collection_path) DO UPDATE
    SET revision = portal_collection_versions.revision + 1,
        updated_at = now();

    RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS portal_documents_collection_version ON portal_documents;
CREATE TRIGGER portal_documents_collection_version
AFTER INSERT OR UPDATE OR DELETE ON portal_documents
FOR EACH ROW EXECUTE FUNCTION portal_bump_collection_version();

CREATE OR REPLACE FUNCTION portal_apply_document_writes(
    expected_documents jsonb,
    expected_collections jsonb,
    writes jsonb
)
RETURNS boolean
LANGUAGE plpgsql
AS $$
DECLARE
    expected_document record;
    expected_collection record;
    write_operation record;
    actual_revision bigint;
BEGIN
    FOR expected_collection IN
        SELECT *
        FROM jsonb_to_recordset(expected_collections) AS expected(path text, revision bigint)
        ORDER BY path
    LOOP
        INSERT INTO portal_collection_versions (collection_path, revision)
        VALUES (expected_collection.path, 0)
        ON CONFLICT (collection_path) DO NOTHING;

        SELECT revision
        INTO actual_revision
        FROM portal_collection_versions
        WHERE collection_path = expected_collection.path
        FOR UPDATE;

        IF actual_revision <> expected_collection.revision THEN
            RETURN false;
        END IF;
    END LOOP;

    FOR expected_document IN
        SELECT *
        FROM jsonb_to_recordset(expected_documents) AS expected(path text, revision bigint)
        ORDER BY path
    LOOP
        SELECT revision
        INTO actual_revision
        FROM portal_documents
        WHERE document_path = expected_document.path
        FOR UPDATE;

        IF expected_document.revision IS NULL THEN
            IF FOUND THEN
                RETURN false;
            END IF;
        ELSIF NOT FOUND OR actual_revision <> expected_document.revision THEN
            RETURN false;
        END IF;
    END LOOP;

    FOR write_operation IN
        SELECT *
        FROM jsonb_to_recordset(writes) AS operation(type text, path text, data jsonb)
    LOOP
        IF write_operation.type = 'delete' THEN
            DELETE FROM portal_documents WHERE document_path = write_operation.path;
        ELSIF write_operation.type IN ('set', 'update') AND jsonb_typeof(write_operation.data) = 'object' THEN
            INSERT INTO portal_documents (document_path, collection_path, document_id, data)
            VALUES (
                write_operation.path,
                regexp_replace(write_operation.path, '/[^/]+$', ''),
                split_part(write_operation.path, '/', array_length(string_to_array(write_operation.path, '/'), 1)),
                write_operation.data
            )
            ON CONFLICT (document_path) DO UPDATE
            SET data = EXCLUDED.data,
                revision = portal_documents.revision + 1,
                updated_at = now();
        ELSE
            RAISE EXCEPTION 'Invalid portal document write operation';
        END IF;
    END LOOP;

    RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION portal_apply_document_writes(jsonb, jsonb, jsonb) FROM PUBLIC;