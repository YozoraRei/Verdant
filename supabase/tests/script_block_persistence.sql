-- Run after all migrations on a disposable database: psql -v ON_ERROR_STOP=1 -f this-file
begin;
insert into auth.users(id,email) values ('00000000-0000-0000-0000-000000000001','t@example.com');
do $$
declare u uuid := '00000000-0000-0000-0000-000000000001'; r public.player_scripts;
begin
  update public.player_scripts set block_workspace='{"version":1,"blocks":[]}', source='a()' where user_id=u;
  select * into r from public.player_scripts where user_id=u;
  assert r.revision = 2, 'content change bumps revision';
  -- An older client upserts only the columns it knows about.
  insert into public.player_scripts(user_id,id,name,source) values(u,'main','main','b()')
    on conflict(user_id,id) do update set name=excluded.name, source=excluded.source;
  update public.player_scripts set x = 5 where user_id=u;
  select * into r from public.player_scripts where user_id=u;
  assert r.block_workspace is not null and r.source='b()' and r.revision=3, 'partial writes keep blocks';
  update public.player_scripts set source='stale' where user_id=u and revision=2;
  assert not found, 'stale revision writes nothing';
  begin
    update public.player_scripts set block_workspace='{}' where user_id=u;
    assert false, 'empty object must be rejected';
  exception when check_violation then null;
  end;
  update public.player_scripts set block_workspace=null where user_id=u;
end $$;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-000000000002';
do $$ begin
  update public.player_scripts set source='hack';
  assert not found, 'another account cannot write';
  assert not exists(select 1 from public.player_scripts), 'another account cannot read';
end $$;
rollback;
