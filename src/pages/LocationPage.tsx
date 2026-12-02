import { useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Check, Coffee, ExternalLink, EyeOff, Hand, Loader2, MapPin, Navigation, Radar, Route, ShieldCheck } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { useCouple } from '@/context/CoupleContext';
import { useLocationShare, type OutgoingStatus } from '@/context/LocationContext';
import { TopBar } from '@/components/ui/TopBar';
import { GlassCard } from '@/components/ui/GlassCard';
import { Avatar } from '@/components/ui/Avatar';
import { Spinner } from '@/components/ui/Spinner';
import { CoupleMap, type MapPerson } from '@/components/location/CoupleMap';
import { cx, distanceKm, googleMapsUrl, timeAgo } from '@/lib/utils';
import type { PartnerLocation } from '@/types';

type Freshness = 'live' | 'recent' | 'old' | 'stale';

function freshness(loc: PartnerLocation | null): Freshness | null {
  if (!loc) return null;
  const mins = (Date.now() - new Date(loc.updated_at).getTime()) / 60000;
  if (mins < 3) return 'live';
  if (mins < 60) return 'recent';
  if (mins < 6 * 60) return 'old';
  return 'stale';
}

function formatDistance(km: number) {
  if (km < 1) return `${Math.round(km * 1000)} m`;
  if (km < 10) return `${km.toFixed(1)} km`;
  return `${Math.round(km).toLocaleString()} km`;
}

function formatAccuracy(m: number | null) {
  if (!m) return null;
  return m < 1000 ? `±${Math.round(m)} m` : `±${(m / 1000).toFixed(1)} km`;
}

export default function LocationPage() {
  const { profile } = useAuth();
  const { partner } = useCouple();
  const loc = useLocationShare();
  const [focus, setFocus] = useState<'both' | 'me' | 'partner'>('both');
  const [confirmStop, setConfirmStop] = useState(false);

  const partnerFirst = partner?.display_name?.split(' ')[0] ?? 'Partner';
  const { mine, partner: theirs } = loc;
  const distance = mine && theirs ? distanceKm(mine.latitude, mine.longitude, theirs.latitude, theirs.longitude) : null;
  const together = distance !== null && distance < 0.15;
  const myFresh = freshness(mine);
  const theirFresh = freshness(theirs);

  const people: MapPerson[] = [
    { key: 'me', name: profile?.display_name ?? 'You', avatar: profile?.avatar_url, location: mine, live: myFresh === 'live' },
    { key: 'partner', name: partner?.display_name ?? 'Partner', avatar: partner?.avatar_url, location: theirs, live: theirFresh === 'live' }
  ];

  const midpoint = mine && theirs ? { lat: (mine.latitude + theirs.latitude) / 2, lon: (mine.longitude + theirs.longitude) / 2 } : null;

  return (
    <div className="aurora min-h-screen pb-12">
      <TopBar title="Find Partner" subtitle={partner ? `You & ${partnerFirst}` : undefined} showBack right={<span />} />

      <div className="space-y-4 px-5">
        {/* ---------- Map ---------- */}
        <div className="relative isolate z-0 h-[340px] overflow-hidden rounded-card border border-white/60 shadow-glass dark:border-white/10 dark:shadow-glass-dark">
          {loc.loading ? (
            <div className="flex h-full items-center justify-center bg-white/40 dark:bg-white/5">
              <Spinner className="text-rose-500" />
            </div>
          ) : mine || theirs ? (
            <CoupleMap people={people} focus={focus} />
          ) : (
            <div className="flex h-full flex-col items-center justify-center gap-3 bg-white/40 px-8 text-center dark:bg-white/5">
              <span className="flex h-14 w-14 items-center justify-center rounded-full bg-rose-100 text-rose-500 dark:bg-rose-500/15">
                <MapPin size={26} />
              </span>
              <p className="font-display text-lg text-ink dark:text-cream">No one’s on the map yet</p>
              <p className="text-sm text-ink-500 dark:text-cream/50">
                Share your location or ask {partnerFirst} where they are. Your pins will show up here together.
              </p>
            </div>
          )}

          {(mine || theirs) && !loc.loading && (
            <>
              {/* Distance pill */}
              <div className="pointer-events-none absolute inset-x-0 top-3 z-[500] flex justify-center">
                <motion.div
                  key={together ? 'together' : distance === null ? 'one' : 'apart'}
                  initial={{ opacity: 0, y: -6 }}
                  animate={{ opacity: 1, y: 0 }}
                  className="rounded-pill bg-white/90 px-4 py-2 text-center shadow-glass backdrop-blur dark:bg-charcoal-100/90"
                >
                  {together ? (
                    <p className="font-display text-lg leading-tight text-rose-500">Together 💞</p>
                  ) : distance !== null ? (
                    <p className="leading-tight text-ink dark:text-cream">
                      <span className="font-display text-lg text-rose-500">{formatDistance(distance)}</span>{' '}
                      <span className="text-sm text-ink-500 dark:text-cream/60">apart</span>
                    </p>
                  ) : (
                    <p className="text-sm text-ink-500 dark:text-cream/60">
                      {theirs ? 'Share yours to see the distance' : `Waiting for ${partnerFirst}’s pin`}
                    </p>
                  )}
                </motion.div>
              </div>

              {/* Focus switch */}
              <div className="absolute bottom-3 left-1/2 z-[500] flex -translate-x-1/2 rounded-pill bg-white/90 p-1 shadow-glass backdrop-blur dark:bg-charcoal-100/90">
                {(
                  [
                    ['both', 'Both'],
                    ['me', 'You'],
                    ['partner', partnerFirst]
                  ] as const
                ).map(([key, label]) => {
                  const disabled = (key === 'me' && !mine) || (key === 'partner' && !theirs);
                  return (
                    <button
                      key={key}
                      disabled={disabled}
                      onClick={() => setFocus(key)}
                      className={cx(
                        'relative rounded-pill px-3.5 py-1.5 text-xs font-semibold transition-colors disabled:opacity-35',
                        focus === key ? 'text-white' : 'text-ink-700 dark:text-cream/70'
                      )}
                    >
                      {focus === key && (
                        <motion.span
                          layoutId="map-focus"
                          className="absolute inset-0 rounded-pill bg-rose-500"
                          transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                        />
                      )}
                      <span className="relative">{label}</span>
                    </button>
                  );
                })}
              </div>
            </>
          )}
        </div>

        {/* ---------- Who's where ---------- */}
        <GlassCard className="divide-y divide-ink/5 p-0 dark:divide-white/5">
          <PersonRow
            name={partner?.display_name ?? 'Partner'}
            label={partnerFirst}
            avatar={partner?.avatar_url}
            location={theirs}
            fresh={theirFresh}
            empty={partner ? `${partnerFirst} hasn’t shared yet` : 'Not linked yet'}
            onFocus={() => setFocus('partner')}
          />
          <PersonRow
            name={profile?.display_name ?? 'You'}
            label="You"
            avatar={profile?.avatar_url}
            location={mine}
            fresh={myFresh}
            empty="You haven’t shared yet"
            onFocus={() => setFocus('me')}
          />
        </GlassCard>

        {/* ---------- Actions ---------- */}
        <div className="grid grid-cols-2 gap-3">
          <button onClick={() => loc.shareNow()} disabled={loc.sharing} className="btn-primary px-3 text-sm">
            {loc.sharing ? <Spinner size={16} /> : <Navigation size={16} />}
            {loc.sharing ? 'Finding you…' : mine ? 'Update mine' : 'Share mine'}
          </button>
          <AskButton status={loc.outgoing} onAsk={loc.askPartner} partnerFirst={partnerFirst} disabled={!partner} />
        </div>

        <AnimatePresence>
          {loc.outgoing === 'unanswered' && (
            <motion.p
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              exit={{ opacity: 0, height: 0 }}
              className="px-2 text-center text-xs text-ink-500 dark:text-cream/50"
            >
              {partnerFirst} hasn’t answered yet. They’ll see your request the next time they open LoveLink (for 30 minutes).
            </motion.p>
          )}
          {loc.error && (
            <motion.p
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="px-2 text-center text-sm text-rose-700 dark:text-rose-300"
              role="alert"
            >
              {loc.error}
            </motion.p>
          )}
        </AnimatePresence>

        {/* ---------- Together tools ---------- */}
        {mine && theirs && !together && midpoint && (
          <div className="grid grid-cols-2 gap-3">
            <a
              href={`https://www.google.com/maps/dir/?api=1&origin=${mine.latitude},${mine.longitude}&destination=${theirs.latitude},${theirs.longitude}`}
              target="_blank"
              rel="noreferrer"
              className="glass-card flex items-center gap-2.5 p-3 active:scale-[0.98]"
            >
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-2xl bg-rose-100 text-rose-500 dark:bg-rose-500/15">
                <Route size={18} />
              </span>
              <span className="min-w-0">
                <span className="block truncate text-sm font-semibold text-ink dark:text-cream">Directions</span>
                <span className="block truncate text-[11px] text-ink-500 dark:text-cream/50">Go to {partnerFirst}</span>
              </span>
            </a>
            <a
              href={`https://www.google.com/maps/search/cafe/@${midpoint.lat},${midpoint.lon},15z`}
              target="_blank"
              rel="noreferrer"
              className="glass-card flex items-center gap-2.5 p-3 active:scale-[0.98]"
            >
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-2xl bg-amber-100 text-amber-600 dark:bg-amber-500/15 dark:text-amber-300">
                <Coffee size={18} />
              </span>
              <span className="min-w-0">
                <span className="block truncate text-sm font-semibold text-ink dark:text-cream">Meet halfway</span>
                <span className="block truncate text-[11px] text-ink-500 dark:text-cream/50">Cafés in the middle</span>
              </span>
            </a>
          </div>
        )}

        {/* ---------- Auto-share ---------- */}
        <GlassCard className="space-y-3">
          <div className="flex items-center justify-between gap-3">
            <div>
              <p className="text-sm font-semibold text-ink dark:text-cream">Auto-share while LoveLink is open</p>
              <p className="mt-0.5 text-xs text-ink-500 dark:text-cream/50">
                Keeps your pin fresh and answers {partnerFirst}’s “where are you?” for you, on any screen.
              </p>
            </div>
            <button
              role="switch"
              aria-checked={loc.autoShare}
              aria-label="Auto-share while LoveLink is open"
              onClick={() => loc.setAutoShare(!loc.autoShare)}
              className={cx(
                'relative h-7 w-12 shrink-0 rounded-full transition-colors',
                loc.autoShare ? 'bg-rose-500' : 'bg-ink-500/25 dark:bg-white/15'
              )}
            >
              <span
                className={cx(
                  'absolute top-1 h-5 w-5 rounded-full bg-white shadow transition-transform',
                  loc.autoShare ? 'translate-x-6' : 'translate-x-1'
                )}
                style={{ left: 0 }}
              />
            </button>
          </div>

          {mine && (
            <div className="border-t border-ink/5 pt-3 dark:border-white/5">
              {confirmStop ? (
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs text-ink-700 dark:text-cream/70">Remove your pin? {partnerFirst} won’t see your last location.</p>
                  <div className="flex shrink-0 gap-1.5">
                    <button
                      onClick={() => setConfirmStop(false)}
                      className="rounded-pill px-3 py-1.5 text-xs font-medium text-ink-500 dark:text-cream/60"
                    >
                      Cancel
                    </button>
                    <button
                      onClick={async () => {
                        await loc.stopSharing();
                        setConfirmStop(false);
                      }}
                      className="rounded-pill bg-rose-500 px-3 py-1.5 text-xs font-semibold text-white"
                    >
                      Remove
                    </button>
                  </div>
                </div>
              ) : (
                <button
                  onClick={() => setConfirmStop(true)}
                  className="flex items-center gap-2 text-xs font-semibold text-ink-500 dark:text-cream/60"
                >
                  <EyeOff size={14} /> Stop sharing and remove my pin
                </button>
              )}
            </div>
          )}
        </GlassCard>

        <p className="flex items-start gap-2 px-2 text-xs leading-relaxed text-ink-500 dark:text-cream/40">
          <ShieldCheck size={15} className="mt-px shrink-0 text-emerald-500" />
          <span>
            Only your own phone can share your location, and only when you tap Share or turn on auto-share. {partnerFirst} can
            ask, never take. They see your last shared pin until you update or remove it.
          </span>
        </p>
      </div>
    </div>
  );
}

function FreshChip({ fresh, updatedAt }: { fresh: Freshness; updatedAt: string }) {
  if (fresh === 'live') {
    return (
      <span className="inline-flex items-center gap-1 rounded-pill bg-emerald-500/10 px-2 py-0.5 text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">
        <span className="h-1.5 w-1.5 animate-pulse-dot rounded-full bg-emerald-500" /> Live
      </span>
    );
  }
  return (
    <span
      className={cx(
        'inline-flex items-center rounded-pill px-2 py-0.5 text-[11px] font-medium',
        fresh === 'recent' && 'bg-ink/5 text-ink-500 dark:bg-white/5 dark:text-cream/60',
        fresh === 'old' && 'bg-amber-500/10 text-amber-700 dark:text-amber-300',
        fresh === 'stale' && 'bg-ink/5 text-ink-500/80 dark:bg-white/5 dark:text-cream/40'
      )}
    >
      {fresh === 'stale' ? `Last seen ${timeAgo(updatedAt)}` : timeAgo(updatedAt)}
    </span>
  );
}

function PersonRow({
  name,
  label,
  avatar,
  location,
  fresh,
  empty,
  onFocus
}: {
  name: string;
  label: string;
  avatar?: string | null;
  location: PartnerLocation | null;
  fresh: Freshness | null;
  empty: string;
  onFocus: () => void;
}) {
  const acc = formatAccuracy(location?.accuracy_meters ?? null);
  return (
    <div className="flex items-center gap-3 px-4 py-3.5">
      <button onClick={onFocus} disabled={!location} className="shrink-0 rounded-full" aria-label={`Show ${label} on the map`}>
        <Avatar name={name} src={avatar} size={42} />
      </button>
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <p className="text-sm font-semibold text-ink dark:text-cream">{label}</p>
          {location && fresh && <FreshChip fresh={fresh} updatedAt={location.updated_at} />}
        </div>
        {location ? (
          <p className="mt-0.5 truncate text-[13px] text-ink-700 dark:text-cream/70">
            {location.label ?? `${location.latitude.toFixed(4)}, ${location.longitude.toFixed(4)}`}
            {acc && <span className="text-ink-500/80 dark:text-cream/40"> · {acc}</span>}
          </p>
        ) : (
          <p className="mt-0.5 text-[13px] text-ink-500 dark:text-cream/40">{empty}</p>
        )}
      </div>
      {location && (
        <a
          href={googleMapsUrl(location.latitude, location.longitude)}
          target="_blank"
          rel="noreferrer"
          className="shrink-0 rounded-full bg-white/70 p-2 text-rose-500 dark:bg-white/10"
          aria-label={`Open ${label}’s location in Maps`}
        >
          <ExternalLink size={15} />
        </a>
      )}
    </div>
  );
}

function AskButton({
  status,
  onAsk,
  partnerFirst,
  disabled
}: {
  status: OutgoingStatus;
  onAsk: () => void;
  partnerFirst: string;
  disabled: boolean;
}) {
  const busy = status === 'sending' || status === 'waiting';
  const content = busy
    ? { icon: <Loader2 size={16} className="animate-spin" />, text: `Asking ${partnerFirst}…` }
    : status === 'shared'
      ? { icon: <Check size={16} />, text: `${partnerFirst} shared` }
      : status === 'declined'
        ? { icon: <Hand size={16} />, text: `${partnerFirst}: not now` }
        : status === 'unanswered'
          ? { icon: <Radar size={16} />, text: 'Ask again' }
          : { icon: <Radar size={16} />, text: `Where’s ${partnerFirst}?` };
  return (
    <button
      onClick={onAsk}
      disabled={disabled || busy}
      className={cx('btn-secondary px-3 text-sm', status === 'shared' && 'border-emerald-400/60 text-emerald-700 dark:text-emerald-300')}
    >
      {content.icon}
      <span className="truncate">{content.text}</span>
    </button>
  );
}
