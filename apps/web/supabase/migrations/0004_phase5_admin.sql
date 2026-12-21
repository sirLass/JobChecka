-- =============================================================================
-- Phase 5 schema additions — owner/admin dashboard, profiles, AI accounting
-- Apply after 0003 (Supabase SQL editor).
--
-- Access model:
-- - profiles/admin_users/admin_audit_log have RLS enabled with NO user
--   policies: only the service role (server code) touches them, except
--   touch_last_seen(), a security-definer function that updates one column.
-- - Admin membership is checked in server code on every /admin route.
-- =============================================================================

-- profiles: one row per auth user, no job content -------------------------------
create table profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  status text not null default 'active',     -- active | suspended
  last_seen_at timestamptz,
  created_at timestamptz not null default now()
);
alter table profiles enable row level security;
create index profiles_last_seen_idx on profiles(last_seen_at desc);
create index profiles_status_idx on profiles(status);

-- Create a profile for every new auth user.
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id) values (new.id) on conflict (id) do nothing;
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Backfill existing users.
insert into profiles (id) select id from auth.users on conflict (id) do nothing;

-- Record activity at most once per day, without letting users touch `status`.
create or replace function public.touch_last_seen() returns void
language sql security definer set search_path = public as $$
  update profiles
     set last_seen_at = now()
   where id = auth.uid()
     and (last_seen_at is null or last_seen_at < now() - interval '1 day');
$$;
revoke all on function public.touch_last_seen() from public;
grant execute on function public.touch_last_seen() to authenticated;

-- admin dashboard --------------------------------------------------------------
create table admin_users (
  user_id uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);
alter table admin_users enable row level security;

-- Seed an admin after applying (replace the email):
--   insert into admin_users (user_id) select id from auth.users where email = 'you@example.com';

create table admin_audit_log (
  id uuid primary key default gen_random_uuid(),
  admin_id uuid not null references auth.users(id) on delete cascade,
  action text not null,                     -- suspend_user | unsuspend_user | delete_user
  target_user_id uuid,
  created_at timestamptz not null default now()
);
alter table admin_audit_log enable row level security;
create index admin_audit_log_created_idx on admin_audit_log(created_at desc);
create index admin_audit_log_target_idx on admin_audit_log(target_user_id);

-- AI usage accounting per check (plan 10.5: estimate AI cost) -------------------
alter table scam_checks add column prompt_tokens int;
alter table scam_checks add column completion_tokens int;
alter table scam_checks add column duration_ms int;

-- Capture-by-source and AI-usage reporting.
create index jobs_source_captured_idx on jobs(source_platform, captured_at desc);
create index scam_checks_ai_usage_idx on scam_checks(created_at desc) where used_ai;
