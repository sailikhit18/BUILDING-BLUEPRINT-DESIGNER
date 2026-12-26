-- Blueprint Designer – complete database for Supabase (all migrations in one file).
-- HOW TO RUN: Supabase dashboard → SQL Editor → New query → paste this whole file → Run.
-- Safe to run again: every statement is "create if not exists" / "create or replace" / "drop policy if exists".
--
-- Tables (all with row-level security – each user can only see and change their own rows):
--   profiles            name, created automatically when someone signs up
--   projects            saved floor plans (the plan itself is JSON in `data`)
--   ai_usage            one row per Qwen request, for the daily AI allowance
--   designer_profiles   the Profile page (location, bio, photo)
-- Functions:
--   use_qwen_quota(task, limit)        called by the server before every Qwen request
--   delete_my_designer_account(text)   lets a user delete their own account from the Profile page

-- ===================== 20261129000000_blueprint_init.sql =====================
-- Blueprint Designer – database schema for Supabase
-- Run once: Supabase dashboard → SQL Editor → paste this file → Run
-- (or `supabase db push` with the Supabase CLI).
--
-- Tables
--   profiles   one row per user (created automatically on sign-up)
--   projects   floor plans; the plan itself (requirements, plot, rooms, furniture) is stored as JSON
--   ai_usage   one row per AI request, used for the daily AI allowance
-- Row-level security: every user can read and change only their own rows.

-- ---------- profiles ----------
create table if not exists public.profiles (
  id          uuid primary key references auth.users (id) on delete cascade,
  name        text check (char_length(name) <= 80),
  created_at  timestamptz not null default now()
);
alter table public.profiles enable row level security;

drop policy if exists "profiles: read own" on public.profiles;
create policy "profiles: read own" on public.profiles for select to authenticated using (id = (select auth.uid()));
drop policy if exists "profiles: update own" on public.profiles;
create policy "profiles: update own" on public.profiles for update to authenticated using (id = (select auth.uid())) with check (id = (select auth.uid()));

-- create the profile when someone signs up (name comes from the sign-up form)
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, name)
  values (new.id, left(coalesce(new.raw_user_meta_data ->> 'name', ''), 80))
  on conflict (id) do nothing;
  return new;
end $$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users for each row execute function public.handle_new_user();

-- ---------- projects ----------
create table if not exists public.projects (
  id          text primary key check (char_length(id) between 8 and 64),
  owner       uuid not null default auth.uid() references auth.users (id) on delete cascade,
  title       text not null default 'My home design' check (char_length(title) <= 80),
  template    text check (char_length(template) <= 40),
  version     integer not null default 3,
  data        jsonb not null check (jsonb_typeof(data) = 'object' and pg_column_size(data) < 1000000),
  score       integer check (score between 0 and 6),
  checks      integer check (checks between 0 and 6),
  valid       boolean not null default false,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index if not exists projects_owner_updated on public.projects (owner, updated_at desc);
alter table public.projects enable row level security;

drop policy if exists "projects: read own" on public.projects;
create policy "projects: read own" on public.projects for select to authenticated using (owner = (select auth.uid()));
drop policy if exists "projects: insert own" on public.projects;
create policy "projects: insert own" on public.projects for insert to authenticated with check (owner = (select auth.uid()));
drop policy if exists "projects: update own" on public.projects;
create policy "projects: update own" on public.projects for update to authenticated using (owner = (select auth.uid())) with check (owner = (select auth.uid()));
drop policy if exists "projects: delete own" on public.projects;
create policy "projects: delete own" on public.projects for delete to authenticated using (owner = (select auth.uid()));

-- ---------- AI allowance ----------
create table if not exists public.ai_usage (
  id          bigint generated always as identity primary key,
  user_id     uuid not null references auth.users (id) on delete cascade,
  task        text not null check (char_length(task) <= 20),
  created_at  timestamptz not null default now()
);
create index if not exists ai_usage_user_time on public.ai_usage (user_id, created_at desc);
alter table public.ai_usage enable row level security;
drop policy if exists "ai_usage: read own" on public.ai_usage;
create policy "ai_usage: read own" on public.ai_usage for select to authenticated using (user_id = (select auth.uid()));
-- no insert/update/delete policies: rows are only added through use_ai_quota()

-- Records one AI request for the signed-in user and returns true while they are under the limit for the last 24 hours.
create or replace function public.use_ai_quota(p_task text, p_limit integer default 100)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  uid  uuid := auth.uid();
  used integer;
begin
  if uid is null then return false; end if;
  select count(*) into used from public.ai_usage where user_id = uid and created_at > now() - interval '24 hours';
  if used >= least(greatest(coalesce(p_limit, 100), 1), 1000) then return false; end if;
  insert into public.ai_usage (user_id, task) values (uid, left(coalesce(p_task, 'ai'), 20));
  return true;
end $$;
revoke all on function public.use_ai_quota(text, integer) from public, anon;
grant execute on function public.use_ai_quota(text, integer) to authenticated;

-- ===================== 20261203000000_qwen.sql =====================
begin;
alter table public.projects drop constraint if exists projects_score_check,
  drop constraint if exists projects_checks_check,
  add constraint projects_score_check check (score between 0 and 9),
  add constraint projects_checks_check check (checks between 0 and 9);
grant select, insert, update, delete on public.projects to authenticated;
grant select on public.projects to anon; -- RLS hides every row from guests
grant select, update on public.profiles to authenticated;
grant select on public.ai_usage to authenticated;
alter table public.ai_usage add column if not exists provider text;
revoke execute on function public.use_ai_quota(text, integer) from authenticated;
create or replace function public.use_qwen_quota(p_task text, p_limit integer default 100)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  uid  uuid := auth.uid();
  used integer;
begin
  if uid is null then return false; end if;
  if p_task is null or p_task not in ('brief','command','repair','explain') then return false; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(uid::text, 0));
  select count(*) into used from public.ai_usage where user_id = uid and created_at > now() - interval '24 hours';
  if used >= least(greatest(coalesce(p_limit, 100), 1), 1000) then return false; end if;
  insert into public.ai_usage (user_id, task, provider) values (uid, p_task, 'qwen');
  return true;
end $$;
revoke all on function public.use_qwen_quota(text, integer) from public, anon;
grant execute on function public.use_qwen_quota(text, integer) to authenticated;

notify pgrst, 'reload schema';
commit;

-- ===================== 20261212000000_profile.sql =====================
begin;
create table if not exists public.designer_profiles (
  id uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  name text not null check (length(name) between 1 and 80),
  location text not null default '' check (length(location)<=120),
  country text not null default '' check (length(country)<=80),
  bio text not null default '' check (length(bio)<=500),
  photo text not null default '' check (length(photo)<=90000 and (photo='' or photo like 'data:image/jpeg;base64,%'))
);
alter table public.designer_profiles enable row level security;
revoke all on public.designer_profiles from public, anon, authenticated;
grant select, insert, update on public.designer_profiles to authenticated;
drop policy if exists own_profile on public.designer_profiles;
create policy own_profile on public.designer_profiles for all to authenticated
using (id=auth.uid()) with check (id=auth.uid());

create or replace function public.delete_my_designer_account(confirmation text)
returns void language plpgsql security definer set search_path='' as $$
begin
  if auth.uid() is null or confirmation is distinct from 'DELETE' then
    raise exception 'Confirmation required';
  end if;
  delete from auth.users where id=auth.uid();
end;
$$;
revoke all on function public.delete_my_designer_account(text) from public, anon;
grant execute on function public.delete_my_designer_account(text) to authenticated;
commit;
