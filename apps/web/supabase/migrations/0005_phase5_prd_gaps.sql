-- =============================================================================
-- Phase 5 PRD gap-closing migration
-- Apply after 0004 (Supabase SQL editor).
--
-- 1. jobs.latest_risk_level / latest_check_status / latest_check_at, kept in
--    sync by a trigger, so the job list can show a risk badge and filter.
-- 2. profiles.ai_checks_enabled + security-definer get/set functions (users
--    have no direct table access).
-- 3. application_events: status history for each job.
-- 4. reports.reviewed_at / reviewed_by for the admin moderation queue.
-- =============================================================================

-- 1. Latest check summary on jobs ----------------------------------------------
alter table jobs add column latest_risk_level text;
alter table jobs add column latest_check_status text;
alter table jobs add column latest_check_at timestamptz;

create or replace function public.sync_job_latest_check() returns trigger
language plpgsql as $$
begin
  update jobs j
     set latest_risk_level = c.risk_level,
         latest_check_status = c.status,
         latest_check_at = c.created_at
    from (
      select risk_level, status, created_at
        from scam_checks
       where job_id = new.job_id
       order by created_at desc
       limit 1
    ) c
   where j.id = new.job_id;
  return new;
end;
$$;

create trigger scam_checks_sync_job
  after insert or update of risk_level, status on scam_checks
  for each row execute function public.sync_job_latest_check();

-- Backfill existing jobs.
update jobs j
   set latest_risk_level = c.risk_level,
       latest_check_status = c.status,
       latest_check_at = c.created_at
  from (
    select distinct on (job_id) job_id, risk_level, status, created_at
      from scam_checks
     order by job_id, created_at desc
  ) c
 where c.job_id = j.id;

create index jobs_user_risk_idx on jobs(user_id, latest_risk_level);

-- 2. AI-check toggle ------------------------------------------------------------
alter table profiles add column ai_checks_enabled boolean not null default true;

create or replace function public.my_ai_checks_enabled() returns boolean
language sql security definer set search_path = public stable as $$
  select coalesce((select ai_checks_enabled from profiles where id = auth.uid()), true);
$$;

create or replace function public.set_ai_checks_enabled(enabled boolean) returns boolean
language plpgsql security definer set search_path = public as $$
begin
  update profiles set ai_checks_enabled = enabled where id = auth.uid();
  return enabled;
end;
$$;

revoke all on function public.my_ai_checks_enabled() from public;
revoke all on function public.set_ai_checks_enabled(boolean) from public;
grant execute on function public.my_ai_checks_enabled() to authenticated;
grant execute on function public.set_ai_checks_enabled(boolean) to authenticated;

-- 3. Application status history ------------------------------------------------
create table application_events (
  id uuid primary key default gen_random_uuid(),
  job_id uuid not null references jobs(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  status text not null,
  created_at timestamptz not null default now()
);
alter table application_events enable row level security;
create policy "own events" on application_events
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create index application_events_job_idx on application_events(job_id, created_at desc);

-- Seed one event per existing application row so history starts from today's state.
insert into application_events (job_id, user_id, status, created_at)
select job_id, user_id, status, updated_at from applications;

-- 4. Report moderation queue ---------------------------------------------------
alter table reports add column reviewed_at timestamptz;
alter table reports add column reviewed_by uuid references auth.users(id) on delete set null;
create index reports_unreviewed_idx on reports(created_at desc) where reviewed_at is null;
