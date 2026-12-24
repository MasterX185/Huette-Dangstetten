CREATE TABLE IF NOT EXISTS worker_rate_limit_buckets (
    bucket_hash text NOT NULL CHECK (length(bucket_hash) = 64),
    category text NOT NULL CHECK (length(category) BETWEEN 1 AND 40),
    window_start_ms bigint NOT NULL,
    request_count integer NOT NULL CHECK (request_count > 0),
    expires_at timestamptz NOT NULL,
    PRIMARY KEY (bucket_hash, category, window_start_ms)
);

CREATE INDEX IF NOT EXISTS worker_rate_limit_buckets_expires_idx
    ON worker_rate_limit_buckets (expires_at);