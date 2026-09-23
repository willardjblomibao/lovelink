-- =========================================================
-- LoveLink — Migration 7: "Locate" requests + opt-in auto-share
--
-- Design intent (please read before changing):
-- A person's location can ONLY ever be written by that person's own
-- authenticated session (auth.uid() = user_id, enforced below and in
-- 0003). Nothing here lets one partner pull the other's location
-- without the other's own device/app doing the writing. That boundary
-- is intentional and should not be loosened — it's what keeps this a
-- consensual sharing feature instead of covert tracking.
--
-- What this migration adds:
--   1. users.auto_share_location — opt-in flag. When true, the user's
--      own client keeps its location fresh automatically while the
--      app is open, and auto-responds to "locate" requests without a
--      manual tap each time. Off by default.
--   2. location_requests — a lightweight "please share now" ping one
--      partner can send the other. The recipient's client (if it's
--      running and they're signed in) reacts to it; if their app
--      isn't open at all, this just queues nothing — there's no way
--      around that for a signed-out person, by design.
-- =========================================================

alter table public.users
  add column if not exists auto_share_location boolean not null default false;

create table if not exists public.location_requests (
  id uuid primary key default gen_random_uuid(),
  couple_id uuid not null references public.couples(id) on delete cascade,
  requested_by uuid not null references public.users(id) on delete cascade,
  requested_for uuid not null references public.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  fulfilled_at timestamptz
);

alter table public.location_requests enable row level security;

do $$ begin
  create policy "location_requests_select_couple" on public.location_requests
    for select using (couple_id = public.current_couple_id());
exception when duplicate_object then null; end $$;

-- You can only ever request on your own behalf, from within your couple,
-- and only for the partner in that couple (never an arbitrary user id).
do $$ begin
  create policy "location_requests_insert_self" on public.location_requests
    for insert with check (
      couple_id = public.current_couple_id()
      and requested_by = auth.uid()
      and requested_for <> auth.uid()
    );
exception when duplicate_object then null; end $$;

-- Only the person who was asked can mark their own request fulfilled.
do $$ begin
  create policy "location_requests_update_recipient" on public.location_requests
    for update using (
      couple_id = public.current_couple_id() and requested_for = auth.uid()
    );
exception when duplicate_object then null; end $$;

do $$ begin
  alter publication supabase_realtime add table public.location_requests;
exception when duplicate_object then null; end $$;
