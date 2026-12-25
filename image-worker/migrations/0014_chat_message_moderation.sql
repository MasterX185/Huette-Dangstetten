ALTER TABLE chat_report_audit
    ADD COLUMN IF NOT EXISTS message_id text;

ALTER TABLE chat_report_audit
    DROP CONSTRAINT IF EXISTS chat_report_audit_action_check;

ALTER TABLE chat_report_audit
    ADD CONSTRAINT chat_report_audit_action_check
    CHECK (action IN ('report_opened', 'report_reviewed', 'report_deleted', 'message_deleted'));

ALTER TABLE chat_report_audit
    DROP CONSTRAINT IF EXISTS chat_report_audit_message_id_check;

ALTER TABLE chat_report_audit
    ADD CONSTRAINT chat_report_audit_message_id_check
    CHECK (
        (action = 'message_deleted' AND message_id IS NOT NULL AND message_id ~ '^[A-Za-z0-9_-]{1,128}$') OR
        (action <> 'message_deleted' AND message_id IS NULL)
    );