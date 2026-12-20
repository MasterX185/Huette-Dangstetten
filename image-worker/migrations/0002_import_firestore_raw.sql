DO $$
DECLARE
    source_table record;
BEGIN
    FOR source_table IN
        SELECT table_name
        FROM information_schema.tables
        WHERE table_schema = current_schema()
          AND table_type = 'BASE TABLE'
          AND table_name ~ '^raw_[a-z0-9_]+$'
    LOOP
        EXECUTE format(
            'INSERT INTO portal_documents (document_path, collection_path, document_id, data)
             SELECT id,
                    regexp_replace(id, ''/[^/]+$'', ''''),
                    split_part(id, ''/'', array_length(string_to_array(id, ''/''), 1)),
                    data
             FROM %I
             ON CONFLICT (document_path) DO NOTHING',
            source_table.table_name
        );
    END LOOP;
END $$;