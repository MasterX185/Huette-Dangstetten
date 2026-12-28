CREATE INDEX CONCURRENTLY IF NOT EXISTS portal_gallery_photos_created_idx
    ON portal_documents (collection_path, (data->>'createdAt') DESC, document_id ASC)
    WHERE collection_path = 'galleryPhotos' AND data ? 'createdAt';