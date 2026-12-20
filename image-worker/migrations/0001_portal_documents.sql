CREATE TABLE IF NOT EXISTS portal_documents (
    document_path text PRIMARY KEY,
    collection_path text NOT NULL,
    document_id text NOT NULL,
    data jsonb NOT NULL CHECK (jsonb_typeof(data) = 'object'),
    revision bigint NOT NULL DEFAULT 1 CHECK (revision > 0),
    updated_at timestamptz NOT NULL DEFAULT now(),
    CHECK (length(document_path) <= 1500),
    CHECK (document_path = collection_path || '/' || document_id),
    CHECK (array_length(string_to_array(document_path, '/'), 1) % 2 = 0),
    CHECK (array_length(string_to_array(collection_path, '/'), 1) % 2 = 1)
);

CREATE INDEX IF NOT EXISTS portal_documents_collection_id_idx
    ON portal_documents (collection_path, document_id);

CREATE INDEX IF NOT EXISTS portal_documents_data_idx
    ON portal_documents USING gin (data jsonb_path_ops);