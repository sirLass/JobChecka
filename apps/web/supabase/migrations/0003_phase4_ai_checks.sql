-- =============================================================================
-- Phase 4 schema additions — AI explanations with Groq tool calling
-- Apply after 0002 (Supabase SQL editor).
--
-- cached: the result was reused from an identical post instead of a new AI
--         call, so it does not count against the daily AI cap.
-- The indexes back the daily-cap count, pending-check polling, and the
-- aggregate report lookups used by the check_user_reports tool.
-- =============================================================================

alter table scam_checks add column cached boolean not null default false;

create index scam_checks_user_created_idx on scam_checks(user_id, created_at desc);
create index scam_checks_pending_idx on scam_checks(status) where status in ('pending', 'running');

create index reports_company_key_idx on reports(company_key) where company_key is not null;
create index reports_domain_key_idx on reports(domain_key) where domain_key is not null;
create index reports_contact_key_idx on reports(contact_key) where contact_key is not null;
