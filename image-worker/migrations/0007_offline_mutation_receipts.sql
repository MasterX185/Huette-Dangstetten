CREATE TABLE IF NOT EXISTS portal_mutation_receipts (
    owner_uid text NOT NULL,
    request_id uuid NOT NULL,
    request_hash text NOT NULL CHECK (request_hash ~ '^[0-9a-f]{64}$'),
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (owner_uid, request_id)
);

CREATE OR REPLACE FUNCTION portal_apply_idempotent_document_writes(
    mutation_owner_uid text,
    mutation_request_id uuid,
    mutation_request_hash text,
    expected_documents jsonb,
    expected_collections jsonb,
    writes jsonb
)
RETURNS text
LANGUAGE plpgsql
AS $$
DECLARE
    inserted_rows integer;
    existing_hash text;
    applied boolean;
BEGIN
    IF mutation_owner_uid IS NULL OR mutation_owner_uid = '' OR mutation_request_hash !~ '^[0-9a-f]{64}$' THEN
        RAISE EXCEPTION 'Invalid offline mutation receipt';
    END IF;

    INSERT INTO portal_mutation_receipts (owner_uid, request_id, request_hash)
    VALUES (mutation_owner_uid, mutation_request_id, mutation_request_hash)
    ON CONFLICT (owner_uid, request_id) DO NOTHING;
    GET DIAGNOSTICS inserted_rows = ROW_COUNT;

    IF inserted_rows = 0 THEN
        SELECT request_hash
        INTO existing_hash
        FROM portal_mutation_receipts
        WHERE owner_uid = mutation_owner_uid AND request_id = mutation_request_id;

        IF existing_hash IS DISTINCT FROM mutation_request_hash THEN
            RAISE EXCEPTION 'Offline mutation request ID was reused with different data';
        END IF;
        RETURN 'duplicate';
    END IF;

    applied := portal_apply_document_writes(expected_documents, expected_collections, writes);
    IF NOT applied THEN
        DELETE FROM portal_mutation_receipts
        WHERE owner_uid = mutation_owner_uid AND request_id = mutation_request_id;
        RETURN 'conflict';
    END IF;

    RETURN 'committed';
END;
$$;

REVOKE ALL ON FUNCTION portal_apply_idempotent_document_writes(text, uuid, text, jsonb, jsonb, jsonb) FROM PUBLIC;