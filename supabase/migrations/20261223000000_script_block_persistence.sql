-- Separate storage for Block mode. Additive and safe to re-run; `source` is never modified here.
alter table public.player_scripts
  add column if not exists block_workspace jsonb,
  add column if not exists editor_mode text not null default 'script',
  add column if not exists revision bigint not null default 1,
  add column if not exists legacy_source text;

alter table public.player_scripts drop constraint if exists player_scripts_editor_mode_valid;
alter table public.player_scripts add constraint player_scripts_editor_mode_valid check (editor_mode in ('script', 'blocks'));
alter table public.player_scripts drop constraint if exists player_scripts_block_workspace_valid;
alter table public.player_scripts add constraint player_scripts_block_workspace_valid check (
  block_workspace is null or (
    jsonb_typeof(block_workspace) = 'object'
    and coalesce(jsonb_typeof(block_workspace -> 'blocks'), '') = 'array'
    and octet_length(block_workspace::text) <= 1048576
  )
);

-- Keep the original text of old block programs: the app rewrites `source` when it upgrades them.
update public.player_scripts set legacy_source = source
where legacy_source is null and block_workspace is null and source like '# verdant-blocks:%';

-- The database owns the revision. Moving or resizing a window does not count as a content change.
create or replace function public.bump_player_script_revision()
returns trigger language plpgsql set search_path = '' as $$
begin
  if (new.name, new.source, new.block_workspace, new.editor_mode)
     is distinct from (old.name, old.source, old.block_workspace, old.editor_mode) then
    new.revision = old.revision + 1;
  else
    new.revision = old.revision;
  end if;
  return new;
end;
$$;
drop trigger if exists player_scripts_revision on public.player_scripts;
create trigger player_scripts_revision before update on public.player_scripts
for each row execute function public.bump_player_script_revision();
revoke all on function public.bump_player_script_revision() from public, anon, authenticated;
