BEGIN;

DROP TABLE IF EXISTS
    public.achievements,
    public.announcements,
    public.app_config,
    public.beverage_audit_logs,
    public.blogs,
    public.calendar_feed_tokens,
    public.cash_guests,
    public.chat_read_receipts,
    public.chat_reads,
    public.chats,
    public.drink_entries,
    public.drink_ingredients,
    public.drinks,
    public.flat_rates,
    public.invitation_responses,
    public.invitations,
    public.locations,
    public.mail,
    public.message_read_by,
    public.message_reactions,
    public.messages,
    public.poll_votes,
    public.polls,
    public.registration_vouchers,
    public.tags,
    public.templates,
    public.users;

COMMIT;