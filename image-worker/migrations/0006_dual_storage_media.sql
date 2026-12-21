DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM media_files WHERE storage_provider NOT IN ('neon', 'b2')) THEN
        RAISE EXCEPTION 'media_files enthält unbekannte Storage-Provider; diese müssen vor der Dual-Storage-Umstellung geprüft und migriert werden';
    END IF;
END $$;

ALTER TABLE media_files DROP CONSTRAINT IF EXISTS media_files_storage_provider_check;
ALTER TABLE media_files
    ADD CONSTRAINT media_files_storage_provider_check CHECK (storage_provider IN ('neon', 'b2'));