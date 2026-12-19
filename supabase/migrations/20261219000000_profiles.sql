-- VERDANT: player profiles linked to Supabase Auth.
-- Run in the Supabase SQL Editor, or via `supabase db push`. Safe to run more than once.
--
-- Security model
--   * A profile row is created by the database (trigger / ensure_my_profile), never from an id sent by the client.
--   * Row Level Security lets a signed-in user read and update only their own row.
--   * Column privileges limit updates to display_name and avatar_url. id, email, created_at and
--     updated_at cannot be changed by a client; add future privileged columns (role, coins, ...) the same way.
--   * Clients cannot insert or delete profile rows (no policy, no privilege). Deleting an auth user cascades.

create table if not exists public.profiles (
  id           uuid primary key references auth.users (id) on delete cascade,
  display_name text,
  email        text,
  avatar_url   text,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  constraint profiles_display_name_length check (display_name is null or char_length(display_name) between 1 and 80),
  constraint profiles_avatar_url_length   check (avatar_url is null or char_length(avatar_url) <= 2048)
);

comment on table  public.profiles is 'One row per Supabase Auth user. id = auth.users.id (the primary key is also the only lookup index needed).';
comment on column public.profiles.email is 'Copied from auth.users by the database. Read-only for clients.';

-- Keep updated_at honest regardless of what the client sends.
create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists profiles_set_updated_at on public.profiles;
create trigger profiles_set_updated_at
  before update on public.profiles
  for each row execute function public.set_updated_at();

-- Builds a profile row from an auth user. Google supplies full_name/name and avatar_url/picture in the user metadata.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, display_name, email, avatar_url)
  values (
    new.id,
    nullif(left(btrim(coalesce(
      new.raw_user_meta_data ->> 'full_name',
      new.raw_user_meta_data ->> 'name',
      split_part(coalesce(new.email, ''), '@', 1)
    )), 80), ''),
    new.email,
    nullif(left(coalesce(new.raw_user_meta_data ->> 'avatar_url', new.raw_user_meta_data ->> 'picture'), 2048), '')
  )
  on conflict (id) do nothing;   -- never a duplicate, even if the trigger and ensure_my_profile race
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Keep the copied email in step with the auth account.
create or replace function public.sync_profile_email()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.profiles set email = new.email where id = new.id;
  return new;
end;
$$;

drop trigger if exists on_auth_user_email_changed on auth.users;
create trigger on_auth_user_email_changed
  after update of email on auth.users
  for each row when (old.email is distinct from new.email)
  execute function public.sync_profile_email();

-- Called by the signed-in client right after login. Covers accounts that existed before this migration.
-- The user is identified by auth.uid() (from the verified JWT); there is no id parameter to forge.
create or replace function public.ensure_my_profile()
returns public.profiles
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
  result public.profiles;
begin
  if me is null then
    raise exception 'Not authenticated' using errcode = '28000';
  end if;

  insert into public.profiles (id, display_name, email, avatar_url)
  select
    u.id,
    nullif(left(btrim(coalesce(
      u.raw_user_meta_data ->> 'full_name',
      u.raw_user_meta_data ->> 'name',
      split_part(coalesce(u.email, ''), '@', 1)
    )), 80), ''),
    u.email,
    nullif(left(coalesce(u.raw_user_meta_data ->> 'avatar_url', u.raw_user_meta_data ->> 'picture'), 2048), '')
  from auth.users u
  where u.id = me
  on conflict (id) do nothing;

  select * into result from public.profiles where id = me;
  return result;
end;
$$;

-- Back-fill accounts created before this migration.
insert into public.profiles (id, display_name, email, avatar_url)
select
  u.id,
  nullif(left(btrim(coalesce(u.raw_user_meta_data ->> 'full_name', u.raw_user_meta_data ->> 'name', split_part(coalesce(u.email, ''), '@', 1))), 80), ''),
  u.email,
  nullif(left(coalesce(u.raw_user_meta_data ->> 'avatar_url', u.raw_user_meta_data ->> 'picture'), 2048), '')
from auth.users u
on conflict (id) do nothing;

-- Row Level Security ---------------------------------------------------------------------------------
alter table public.profiles enable row level security;
alter table public.profiles force row level security;

drop policy if exists profiles_select_own on public.profiles;
create policy profiles_select_own on public.profiles
  for select to authenticated
  using (id = (select auth.uid()));

drop policy if exists profiles_update_own on public.profiles;
create policy profiles_update_own on public.profiles
  for update to authenticated
  using      (id = (select auth.uid()))
  with check (id = (select auth.uid()));

-- Privileges. Supabase grants broad defaults on new tables, so remove them first, then grant the minimum.
revoke all on public.profiles from anon, authenticated;
grant select on public.profiles to authenticated;
grant update (display_name, avatar_url) on public.profiles to authenticated;

-- Functions are executable by PUBLIC by default; restrict them.
revoke all on function public.set_updated_at()      from public, anon, authenticated;
revoke all on function public.handle_new_user()     from public, anon, authenticated;
revoke all on function public.sync_profile_email()  from public, anon, authenticated;
revoke all on function public.ensure_my_profile()   from public, anon;
grant execute on function public.ensure_my_profile() to authenticated;
