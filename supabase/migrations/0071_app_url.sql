-- ============================================================
-- The app's address, so that {{task}} in messages of form automations (0067) is
-- a link. Until now it was only known once a browser notification had gone out,
-- and without it the message had the task's title as plain text.
-- An address that's there already stays. Safe to run more than once.
-- ============================================================
update public.app_config set app_url = 'https://task-mate-henna.vercel.app' where app_url is null;
