-- =========================================================
-- LoveLink — Migration 9: Find Partner upgrades
--
-- Safe to run more than once.
--
-- Same consent rule as 0003/0007: only YOUR OWN device can ever write
-- or remove your location. This migration only adds ways to share less.
--
--   1. "Stop sharing": you can delete your own location row, so your
--      partner no longer sees your last pin.
--   2. "Not now": when your partner asks where you are, you can decline,
--      and they see that you answered instead of waiting forever.
-- =========================================================

-- ---------- 1. Remove your own location ----------
do $$ begin
  create policy "locations_delete_self" on public.locations
    for delete using (couple_id = public.current_couple_id() and user_id = auth.uid());
exception when duplicate_object then null; end $$;

-- ---------- 2. Decline a "where are you?" request ----------
alter table public.location_requests
  add column if not exists declined_at timestamptz;

-- So the app can quickly find requests still waiting for an answer.
create index if not exists location_requests_open_idx
  on public.location_requests (requested_for, created_at desc)
  where fulfilled_at is null and declined_at is null;

-- Make the API notice the new column right away.
notify pgrst, 'reload schema';
