-- Ensure authenticated players can remove only their own saved scripts.
-- This is additive for projects where the original player-data migration ran before DELETE was granted.
grant usage on schema public to authenticated;
grant select, insert, update, delete on table public.player_scripts to authenticated;

drop policy if exists player_scripts_delete_own on public.player_scripts;
create policy player_scripts_delete_own on public.player_scripts
for delete to authenticated
using (user_id = (select auth.uid()));
