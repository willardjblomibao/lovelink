# LoveLink 💗

A premium, private couple app. Two accounts — Boyfriend and Girlfriend — connect with a
6‑character invite code, then get a real-time synced space: love notes, a shared memory
vault, a couple calendar, mood check-ins, a locket photo widget, a bucket list, secret
surprises, and a shared Pomodoro for studying together.

Built with **React + Vite + TypeScript + Tailwind CSS + Framer Motion + Supabase**, installable
as a PWA on both partners' phones.

---

## 1. Prerequisites

- Node.js 18+
- A free [Supabase](https://supabase.com) project
- (Optional) A Google Cloud OAuth client, if you want Google Sign-In

## 2. Set up Supabase

1. Create a new Supabase project.
2. Open **SQL Editor** and run, in order:
   `0001_init.sql` → `0002_mood_dedupe_and_editing.sql` → `0003_locations.sql` →
   `0004_location_labels.sql` → `0005_custom_moods.sql` → `0006_calls.sql` →
   `0007_location_requests_and_autoshare.sql` → `0008_chat_media_replies_daily_question.sql` →
   `0009_location_stop_and_decline.sql`.
   The first creates the full schema; the second adds a per-day unique constraint on moods
   (cleaning up any pre-existing duplicates first); the third adds partner location sharing;
   the fourth adds a human-readable place name column; the fifth allows custom mood text/emoji;
   the sixth adds voice/video calling; the seventh adds "locate" requests and opt-in
   auto-share; the eighth adds photos, replies and emoji reactions in chat, plus the Daily
   Question. Migration 1 creates:
   - Tables: `users`, `couples`, `messages`, `typing_status`, `memories`, `events`, `moods`,
     `bucket_list`, `locket_photos`, `surprises`, `study_sessions`, `study_tasks`
   - RPC functions `create_couple` / `join_couple` for invite-code linking
   - A trigger that auto-creates a `public.users` row on signup
   - Row Level Security policies so **only the two linked partners** can ever read/write
     their shared data
   - Storage buckets: `memories`, `locket`, `avatars`
   - Realtime publication for live sync tables
3. Under **Authentication → Providers**, enable **Email** (on by default) and, if desired,
   **Google** (paste your OAuth client ID/secret; set the redirect URL Supabase gives you in
   your Google Cloud console).
4. Under **Authentication → URL Configuration**, add your dev URL (e.g. `http://localhost:5173`)
   and your production domain to the allow list.

## 3. Configure the app

```bash
cp .env.example .env
# then fill in:
# VITE_SUPABASE_URL=https://YOUR_PROJECT.supabase.co
# VITE_SUPABASE_ANON_KEY=your-anon-key
```

Both values are on your Supabase project's **Settings → API** page.

## 4. Install & run

```bash
npm install
npm run dev
```

Open `http://localhost:5173`. Sign up on two different browsers/devices (or in an
incognito window) to simulate both partners, choose Boyfriend on one and Girlfriend on
the other, generate an invite code on one, and enter it on the other to link the couple.

## 5. Build for production / installable PWA

```bash
npm run build
npm run preview   # sanity-check the production build locally
```

Deploy the `dist/` folder to any static host (Vercel, Netlify, Cloudflare Pages, etc.) over
HTTPS — required for the PWA install prompt and service worker. On iOS, "Add to Home Screen"
from Safari's share sheet installs it; on Android/Chrome, the browser will offer an install
banner automatically.

Replace the placeholder icons in `public/icons/` with your real app icon (192×192, 512×512,
and a 180×180 Apple touch icon) before shipping.

## Project structure

```
src/
  components/
    ui/         Button, Input, GlassCard, Avatar, BottomNav, TopBar, Spinner
    effects/    FloatingHearts, HeartBurst, Confetti, RippleSurface
    home/       TogetherCounter, DailyQuote, PresenceBadge
  context/      AuthContext, CoupleContext, ThemeContext
  hooks/        useMessages, useMood, useCountdown, useStudySession
  pages/        Home, LoveNotes, Memories, CalendarPage, StudyTogether,
                MoodPage, Locket, BucketList, SecretSurprise, More, Settings
  pages/auth/   Welcome, Login, SignUp, ChooseRole, LinkPartner
  routes/       ProtectedRoute (auth → role → link gating)
  lib/          supabase client, formatting/date utilities
  types/        Shared TypeScript types mirroring the DB schema
supabase/
  migrations/0001_init.sql   Full schema, RLS, RPCs, storage, realtime
```

## How the invite code works

- `create_couple(role)` (SQL RPC) generates a unique 6-character code (uppercase letters +
  digits, ambiguous characters like `0/O` and `1/I` excluded), inserts a `couples` row with
  the creator in the chosen role slot, and stamps the creator's `users.couple_id`.
- `join_couple(code, role)` looks up the couple by code, validates the requested role slot is
  open (and that you're not linking to yourself), fills the slot, sets `connected_at`, and
  stamps the joiner's `users.couple_id`.
- From that moment, every table (`messages`, `memories`, `events`, `moods`, …) is scoped by
  `couple_id`, and RLS policies check `couple_id = current_couple_id()` — so no other account
  can ever read or write into a couple's data, even via the API directly.

## Real-time sync

Supabase Realtime (Postgres CDC) powers: instant love notes, typing indicators, read
receipts, presence (`is_online` heartbeat + visibility events), live photo/locket sync, mood
updates, and the shared Pomodoro timer/checklist — all via `supabase.channel(...).on('postgres_changes', ...)`
subscriptions scoped per couple, so both phones update within milliseconds of each other.

## What's new in this update

- **Editable anniversary** — pencil icon on the Calendar reopens the date picker anytime.
- **Editable & deletable calendar events**, plus a **"Add to phone calendar"** button per
  event and for the anniversary — downloads a real `.ics` file that Apple Calendar, Google
  Calendar, and Outlook all import natively (recurring yearly for birthdays/anniversary).
- **"Notes" renamed to "Chats"**, with real notifications: an in-app toast + unread badge on
  the bottom nav whenever your partner sends a message while you're elsewhere in the app, and
  a native browser notification if you've granted permission (toggle in Settings) and the tab
  is backgrounded.
- **Mood is now a shared status**, shown on the Home dashboard as a Facebook-style "feeling —"
  line for both partners with a heart between them, plus a 🔥 streak badge for consecutive
  days you've both checked in.
- **Daily quote** already rotates automatically every day for both partners (it's derived from
  the calendar date, so no action needed — confirmed working as intended).
- **Memories**: tap any photo/video to open it full-screen; the uploader gets a delete button.
- **Study Together tasks** are now editable (pencil) and deletable (trash), in addition to
  checking them off.
- **Secret Surprises** can be edited (title, message, unlock time) by their creator up until
  the moment they're unlocked.
- **Mood duplicate-save bug fixed**: mood check-ins now `upsert` against a `(couple, user, day)`
  unique constraint instead of inserting a new row every tap, plus a client-side guard blocks
  overlapping requests — so rapid taps update one row, not several.
- **New feature — "Thinking of You"**: a one-tap button on Home instantly sends a preset love
  note to your partner (with the heart-burst animation), no typing required.
- **New feature — check-in streak**: Home shows a flame badge counting consecutive days both
  of you have logged a mood.
- **New feature — Find Partner**: a location page where either partner can tap "Share my
  current location" (uses the browser's Geolocation API, permission-gated) to post their
  coordinates; the other partner sees it on an embedded map with a **readable place name**
  (e.g. "SM City Cabanatuan" instead of raw coordinates, via free reverse-geocoding — no API
  key needed), an "updated Xm/h/d ago" timestamp, an "Open in Maps" link, and the live
  distance between you. Nothing is tracked automatically or in the background — it only
  updates when someone taps share.

- **New feature — Voice & video calls**: phone and video call buttons in the top-right of
  Chats (like WhatsApp/Messenger). Uses **WebRTC** for real peer-to-peer audio/video between
  the two phones — no third-party calling service, no per-minute cost. Signaling (who's
  calling whom, ringing/accept/decline state) goes through a `calls` table + Supabase
  Realtime; the actual call offer/answer and ICE candidates are exchanged the same way, and
  once connected, audio/video streams flow directly device-to-device.
  - **Important — HTTPS required**: camera/microphone access only works over HTTPS (your
    Vercel URL already is) or on `localhost`. It will not work if you ever try it over plain
    `http://`.
  - **Important — no TURN server**: this uses free public STUN servers only, which handle the
    vast majority of home Wi-Fi ↔ mobile data combinations, but not every network (e.g. some
    corporate/campus networks with strict NAT). If a call rings but never connects, that's the
    likely cause. A TURN server (e.g. via a service like Twilio, Metered, or self-hosted coturn)
    would fix that at the cost of running/paying for that separate service — happy to wire it
    in if it comes up.
  - A call auto-marks itself "missed" after 45 seconds of no answer.
  - This is the one feature in this app I could not end-to-end test on real devices myself
    (no camera/mic in this sandbox) — please test thoroughly on both your phones, especially
    on the exact networks you'll actually use it on.

## What's new — chat works offline

No database changes needed.

- **Read offline**: your last 200 messages are saved on the phone, so Chats opens and
  scrolls with no internet (after the app has been opened online once).
- **Write offline**: messages and photos you send without internet show right away with
  a clock ("Waiting for internet") and a banner. They're saved on the phone, so they
  survive closing the app, and they're sent automatically, in order, when you're back
  online. Each has its own id, so nothing gets posted twice.
- **Reactions** made offline are sent when you reconnect.
- If the server refuses a message (not a connection problem), it shows **Not sent ·
  Retry** with a delete option.
- The app itself opens offline too (installed app + saved profile), and signing out
  wipes everything saved on the phone.

Your partner receives the messages once your phone is back online; delivery between
two phones still needs the internet at some point.

## What's new — Find Partner

**Run `0009_location_stop_and_decline.sql`** in the SQL Editor (after 0008).

- **One map for both of you**: avatar pins, a precision circle, a line between you, the
  distance ("11 km apart", or "Together 💞"), and Both / You / Partner focus buttons.
  Map: OpenStreetMap (free, no API key or account needed; dark mode included).
- **"Where's …?" with an answer**: after you ask, you see *Asking…*, then *shared* or
  *not now*. If they haven't opened the app, you're told they'll see it later (30 min).
- **Answer from any screen**: when your partner asks, a pop-up offers *Share* or *Not now*,
  wherever you are in the app. Requests sent while the app was closed show up when you open it.
- **Auto-share works app-wide**: it used to run only while the Find Partner page was open.
  It now saves only when you've moved or a minute has passed, and looks up the place name
  only after a real move.
- **Freshness at a glance**: *Live*, "12m ago", or "Last seen 2d ago", plus how precise the pin is.
- **Directions** and **Meet halfway** (cafés near the midpoint), opening in Google Maps.
- **Stop sharing**: remove your pin so your partner no longer sees your last location.

Consent is unchanged: only your own phone can write your location; your partner can only ask.

## What's new — chats, living Home & Daily Question

**Run `0008_chat_media_replies_daily_question.sql`** in the SQL Editor (after 0007) before
deploying this version.

- **Photos in chat** — tap the image button to send a photo; tap a photo to view it full-screen.
- **Replies** — swipe a message right (or long-press → Reply) to quote it in your answer.
- **Reactions** — long-press (or double-tap for ❤️) to react with ❤️ 😂 😮 😢 👍 🔥.
- **Chat look** — messages grouped by day, "Today/Yesterday" separators, new input bar.
- **Living Home** — your partner's mood, a countdown to your next date from the calendar,
  "On this day" memories from past months/years, and the Daily Question.
- **Daily Question** — one fun question a day for both of you. Your partner's answer stays
  hidden until you answer too (enforced by the database, not just the screen).
- **Fresh look** — soft aurora backgrounds, frosted cards, and a new bottom bar with a raised
  heart button that sends "thinking of you" from any screen.

## Notes & next steps

- **Google Sign-In** requires provider setup in the Supabase dashboard (see step 2.3) — the
  client-side call (`signInWithOAuth`) is already wired up in `AuthContext`.
- **Push notifications** (e.g. "your partner sent a love note") aren't included here since they
  require a server-side push service (web push + VAPID keys, or FCM) — the schema and realtime
  layer are ready to trigger them from a Supabase Edge Function if you want to add this next.
- **Encryption**: communication is protected in transit via TLS and at rest via Supabase's
  storage encryption, with RLS enforcing that only the two linked partners can query the data.
  True end-to-end (client-side) encryption of message content is a natural follow-up if needed.
