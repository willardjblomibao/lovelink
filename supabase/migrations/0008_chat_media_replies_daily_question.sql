-- =========================================================
-- LoveLink — Migration 8: chat photos, replies, reactions,
-- and the Daily Question.
--
-- Safe to run more than once.
-- =========================================================

-- ---------- 1. Chats: photos + replies ----------
-- image_url: a photo sent in chat (stored in the "chat" bucket below).
--            A photo-only message has content = ''.
-- reply_to_id: the message this one is replying to (quoted above it).
-- Reactions reuse the existing messages.reaction column, which now holds
-- an emoji ("❤️", "😂", …). Older rows with reaction = 'heart' still show
-- as ❤️ in the app.
alter table public.messages
  add column if not exists image_url text,
  add column if not exists reply_to_id uuid references public.messages(id) on delete set null;

create index if not exists messages_reply_to_idx on public.messages (reply_to_id);

-- ---------- 2. Storage bucket for chat photos ----------
-- Same model as the existing memories/locket buckets: authenticated
-- members upload; files are readable by URL (paths are random UUIDs
-- under the couple's folder); uploaders can delete their own files.
insert into storage.buckets (id, name, public)
values ('chat', 'chat', true)
on conflict (id) do nothing;

do $$ begin
  create policy "chat_storage_upload" on storage.objects
    for insert to authenticated
    with check (bucket_id = 'chat');
exception when duplicate_object then null; end $$;

do $$ begin
  create policy "chat_storage_read" on storage.objects
    for select using (bucket_id = 'chat');
exception when duplicate_object then null; end $$;

-- (Deleting your own uploads is already covered by "storage_owner_delete".)

-- ---------- 3. Daily Question ----------
-- One shared question per day (picked by the app from the date, like the
-- daily quote). Each partner answers once per day; they can edit it that
-- day. A partner's answer stays HIDDEN from you until you've answered too —
-- enforced here in the database, not just in the UI.
create table if not exists public.daily_answers (
  id uuid primary key default gen_random_uuid(),
  couple_id uuid not null references public.couples(id) on delete cascade,
  user_id uuid not null references public.users(id) on delete cascade,
  question_date date not null,
  answer text not null check (length(trim(answer)) > 0 and length(answer) <= 1000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (couple_id, user_id, question_date)
);

alter table public.daily_answers enable row level security;

-- Has the signed-in user answered this couple's question for that day?
-- SECURITY DEFINER so the select policy below can ask this without the
-- policy querying its own table (which Postgres rejects as recursion).
create or replace function public.i_answered(p_couple uuid, p_date date)
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select exists (
    select 1 from public.daily_answers
    where couple_id = p_couple and question_date = p_date and user_id = auth.uid()
  );
$$;

grant execute on function public.i_answered(uuid, date) to authenticated;

-- You can always see your own answer. You can see your partner's answer
-- for a day only once you've answered that same day yourself.
do $$ begin
  create policy "daily_answers_select" on public.daily_answers
    for select using (
      couple_id = public.current_couple_id()
      and (user_id = auth.uid() or public.i_answered(couple_id, question_date))
    );
exception when duplicate_object then null; end $$;

do $$ begin
  create policy "daily_answers_insert_own" on public.daily_answers
    for insert with check (user_id = auth.uid() and couple_id = public.current_couple_id());
exception when duplicate_object then null; end $$;

do $$ begin
  create policy "daily_answers_update_own" on public.daily_answers
    for update using (user_id = auth.uid()) with check (user_id = auth.uid());
exception when duplicate_object then null; end $$;

-- Lets the app show "Your partner has answered" without revealing the answer.
create or replace function public.daily_answer_status(p_date date)
returns table (user_id uuid, answered boolean)
language sql
security definer
set search_path = public
stable
as $$
  select a.user_id, true
  from public.daily_answers a
  where a.couple_id = public.current_couple_id()
    and a.question_date = p_date;
$$;

grant execute on function public.daily_answer_status(date) to authenticated;

-- Live updates when your partner answers.
do $$ begin
  alter publication supabase_realtime add table public.daily_answers;
exception when duplicate_object then null; end $$;

-- Make the API notice the new columns right away (otherwise it can keep
-- saying "column image_url not found" for a little while).
notify pgrst, 'reload schema';
