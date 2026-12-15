-- =====================================================================================
-- Factions and practices (engine v1, world/v1/factions.py). NOT APPLIED: for Danny's OK.
-- Three new read-only tables for the site. Nothing else changes. After applying, set
-- WORLD_FACTIONS=1 for world/publish.py so the nightly sends them.
--   sandbox_factions          movements that grew from shared beliefs: leader, belief, when founded and ended
--   sandbox_faction_members   who joined and left each movement, and when
--   sandbox_practices         customs, rites and shrines, with the house, movement or place they belong to
-- Rollback: drop table if exists public.sandbox_practices, public.sandbox_faction_members, public.sandbox_factions;
-- =====================================================================================

create table public.sandbox_factions (id bigint primary key, name text, founded_year int, founded_season text,
  leader_id bigint, belief text, dimension text, parent_id bigint, merged_into bigint,
  dissolved_year int, dissolved_season text, end_reason text);
create table public.sandbox_faction_members (id bigint primary key, faction_id bigint, person_id bigint,
  joined_year int, joined_season text, left_year int, left_season text);
create table public.sandbox_practices (id bigint primary key, kind text, name text, symbol text, house_id bigint,
  faction_id bigint, place_id bigint, season text, founded_year int, founded_season text, active boolean, description text);

do $$
declare t text;
begin
  foreach t in array array['sandbox_factions', 'sandbox_faction_members', 'sandbox_practices']
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy "public read" on public.%I for select to anon, authenticated using (true)', t);
    execute format('revoke insert, update, delete on public.%I from anon, authenticated', t);
  end loop;
end $$;
