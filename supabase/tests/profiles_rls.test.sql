-- Run after stub_supabase.sql (plain Postgres) or against a throwaway Supabase branch/local stack, after the migration.
-- Every check raises an exception on failure, so `psql -v ON_ERROR_STOP=1 -f` exits non-zero.
\set ON_ERROR_STOP on
begin;

insert into auth.users (id, email, raw_user_meta_data) values
  ('11111111-1111-1111-1111-111111111111', 'alice@example.com', '{"full_name":"Alice Google","picture":"https://example.com/a.png"}'),
  ('22222222-2222-2222-2222-222222222222', 'bob@example.com',   '{"name":"Bob"}');

-- 1. Trigger created exactly one profile per user, with Google metadata mapped.
do $$ begin
  assert (select count(*) from public.profiles) = 2, 'expected 2 profiles from trigger';
  assert (select display_name from public.profiles where email = 'alice@example.com') = 'Alice Google', 'display_name mapping';
  assert (select avatar_url from public.profiles where email = 'alice@example.com') = 'https://example.com/a.png', 'avatar mapping';
  assert (select display_name from public.profiles where email = 'bob@example.com') = 'Bob', 'name fallback';
end $$;

-- 2. Anonymous role sees nothing and cannot call ensure_my_profile.
set local role anon;
do $$ begin
  begin perform count(*) from public.profiles; raise exception 'anon could select'; exception when insufficient_privilege then null; end;
  begin perform public.ensure_my_profile(); raise exception 'anon could call ensure_my_profile'; exception when insufficient_privilege then null; end;
end $$;
reset role;

-- 3. Alice: reads only her own row; ensure_my_profile is idempotent (no duplicate).
set local role authenticated;
select set_config('request.jwt.claim.sub', '11111111-1111-1111-1111-111111111111', true);
do $$ begin
  assert (select count(*) from public.profiles) = 1, 'alice must see exactly one row';
  assert (select id from public.profiles) = '11111111-1111-1111-1111-111111111111', 'alice sees her own row';
  perform public.ensure_my_profile();
  perform public.ensure_my_profile();
  assert (select count(*) from public.profiles) = 1, 'ensure_my_profile must not duplicate';
  assert (public.ensure_my_profile()).email = 'alice@example.com', 'ensure_my_profile returns own row';
end $$;

-- 4. Alice may update her permitted fields, and updated_at moves (now() is frozen inside this test transaction,
--    so backdate the row as the table owner first).
reset role;
update public.profiles set updated_at = now() - interval '1 day' where id = '11111111-1111-1111-1111-111111111111';
set local role authenticated;
select set_config('request.jwt.claim.sub', '11111111-1111-1111-1111-111111111111', true);
do $$ begin
  update public.profiles set display_name = 'Alice Renamed', avatar_url = 'https://example.com/new.png';
  assert (select display_name from public.profiles) = 'Alice Renamed', 'display_name update';
  assert (select updated_at from public.profiles) > now() - interval '1 hour', 'updated_at must advance';
end $$;

-- 5. Alice cannot change privileged columns...
do $$ begin
  begin update public.profiles set email = 'evil@example.com'; raise exception 'email update allowed'; exception when insufficient_privilege then null; end;
  begin update public.profiles set id = '33333333-3333-3333-3333-333333333333'; raise exception 'id update allowed'; exception when insufficient_privilege then null; end;
  begin update public.profiles set created_at = now() - interval '10 years'; raise exception 'created_at update allowed'; exception when insufficient_privilege then null; end;
  begin update public.profiles set updated_at = now() - interval '10 years'; raise exception 'updated_at update allowed'; exception when insufficient_privilege then null; end;
end $$;

-- 6. ...cannot insert or delete, and cannot touch Bob's row.
do $$
declare n int;
begin
  begin insert into public.profiles (id) values ('33333333-3333-3333-3333-333333333333'); raise exception 'insert allowed'; exception when insufficient_privilege then null; end;
  begin delete from public.profiles; raise exception 'delete allowed'; exception when insufficient_privilege then null; end;
  update public.profiles set display_name = 'hacked' where id = '22222222-2222-2222-2222-222222222222';
  get diagnostics n = row_count;
  assert n = 0, 'alice must not update bob (RLS filters the row)';
  assert (select count(*) from public.profiles where id = '22222222-2222-2222-2222-222222222222') = 0, 'alice must not read bob';
end $$;

-- 7. Bob is unaffected, and checks also hold when the id is smuggled via the update payload.
reset role;
do $$ begin
  assert (select display_name from public.profiles where email = 'bob@example.com') = 'Bob', 'bob untouched';
end $$;

-- 8. Display name validation.
set local role authenticated;
select set_config('request.jwt.claim.sub', '22222222-2222-2222-2222-222222222222', true);
do $$ begin
  begin update public.profiles set display_name = repeat('x', 81); raise exception 'long name allowed'; exception when check_violation then null; end;
  begin update public.profiles set display_name = ''; raise exception 'empty name allowed'; exception when check_violation then null; end;
end $$;
reset role;

-- 9. Email change propagates; deleting the auth user cascades.
update auth.users set email = 'bob2@example.com' where id = '22222222-2222-2222-2222-222222222222';
do $$ begin assert (select email from public.profiles where id = '22222222-2222-2222-2222-222222222222') = 'bob2@example.com', 'email sync'; end $$;
delete from auth.users where id = '22222222-2222-2222-2222-222222222222';
do $$ begin assert (select count(*) from public.profiles) = 1, 'cascade delete'; end $$;

-- 10. Running the whole migration again is a no-op (idempotent) -- checked by the runner script.
rollback;
select 'ALL PROFILE/RLS CHECKS PASSED' as result;
