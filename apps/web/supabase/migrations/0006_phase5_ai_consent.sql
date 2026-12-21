-- =============================================================================
-- Phase 5 PRD completion migration
-- Apply after 0005 (Supabase SQL editor).
--
-- 1. profiles.ai_consent: explicit consent before the first AI call (PRD 8.1).
--    null = undecided, 'granted' = AI allowed, 'declined' = rules only.
-- 2. Helper functions so users never touch the profiles table directly.
-- =============================================================================

alter table profiles add column ai_consent text check (ai_consent in ('granted', 'declined'));

create or replace function public.my_ai_consent() returns text
language sql security definer set search_path = public stable as $$
  select ai_consent from profiles where id = auth.uid();
$$;

create or replace function public.set_ai_consent(consent text) returns text
language plpgsql security definer set search_path = public as $$
begin
  if consent not in ('granted', 'declined') then
    raise exception 'invalid consent value';
  end if;
  update profiles
     set ai_consent = consent,
         -- Declining turns AI off; granting leaves the existing toggle alone.
         ai_checks_enabled = case when consent = 'declined' then false else ai_checks_enabled end
   where id = auth.uid();
  return consent;
end;
$$;

revoke all on function public.my_ai_consent() from public;
revoke all on function public.set_ai_consent(text) from public;
grant execute on function public.my_ai_consent() to authenticated;
grant execute on function public.set_ai_consent(text) to authenticated;
