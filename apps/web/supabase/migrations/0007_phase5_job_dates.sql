-- =============================================================================
-- Phase 5 PRD completion: posted / expiration dates on saved jobs
-- Apply after 0006 (Supabase SQL editor).
--
-- posted_at_approximate is true when the date was derived from a relative
-- phrase ("5d ago") using the paste date instead of an explicit date in the post.
-- =============================================================================

alter table jobs add column posted_at date;
alter table jobs add column expires_at date;
alter table jobs add column posted_at_approximate boolean not null default false;

create index jobs_expires_idx on jobs(user_id, expires_at);
