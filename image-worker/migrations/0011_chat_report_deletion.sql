ALTER TABLE chat_report_audit
    DROP CONSTRAINT IF EXISTS chat_report_audit_report_id_fkey;

ALTER TABLE chat_report_audit
    DROP CONSTRAINT IF EXISTS chat_report_audit_action_check;

ALTER TABLE chat_report_audit
    ADD CONSTRAINT chat_report_audit_action_check
    CHECK (action IN ('report_opened', 'report_reviewed', 'report_deleted'));