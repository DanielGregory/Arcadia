-- =====================================================================================
-- Songs of the legends (engine v1.2, world/v12/songs.py). NOT APPLIED: for Danny's OK.
-- Adds one nullable column; nothing else changes. After applying, set WORLD_SONGS=1 for
-- world/publish.py so the nightly sends the songs.
-- Rollback: alter table public.sandbox_legends drop column if exists song;
-- =====================================================================================
alter table public.sandbox_legends add column if not exists song text;
