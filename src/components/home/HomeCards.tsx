import { useState } from 'react';
import { Link } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { format } from 'date-fns';
import { CalendarHeart, ChevronRight, Images, MessageCircleHeart, Pencil, Lock, Sparkles } from 'lucide-react';
import { GlassCard } from '@/components/ui/GlassCard';
import { Spinner } from '@/components/ui/Spinner';
import { triggerHeartBurst } from '@/components/effects/HeartBurst';
import type { NextDate, OnThisDayMemory } from '@/hooks/useHomeHighlights';
import type { useDailyQuestion } from '@/hooks/useDailyQuestion';
import { cx } from '@/lib/utils';

const KIND_EMOJI: Record<string, string> = {
  anniversary: '💞',
  birthday: '🎂',
  date: '🌹',
  reminder: '⏰',
  custom: '✨'
};

export function NextDateCard({ next, delay = 0 }: { next: NextDate | null; delay?: number }) {
  if (!next) {
    return (
      <GlassCard delay={delay} className="flex h-full flex-col justify-between gap-3 p-4">
        <span className="flex h-10 w-10 items-center justify-center rounded-2xl bg-rose-100 text-rose-500 dark:bg-rose-500/15">
          <CalendarHeart size={20} />
        </span>
        <div>
          <p className="text-sm font-semibold text-ink dark:text-cream">No dates planned</p>
          <Link to="/calendar" className="mt-1 inline-flex items-center text-xs font-semibold text-rose-500">
            Plan one <ChevronRight size={14} />
          </Link>
        </div>
      </GlassCard>
    );
  }
  const today = next.daysAway === 0;
  return (
    <GlassCard delay={delay} className="h-full p-0">
      <Link to="/calendar" className="flex h-full flex-col justify-between gap-3 p-4">
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-semibold uppercase tracking-[0.08em] text-rose-500">Next up</span>
          <span className="text-lg" aria-hidden="true">
            {KIND_EMOJI[next.kind] ?? '✨'}
          </span>
        </div>
        <div>
          {today ? (
            <p className="font-display text-3xl font-semibold leading-none text-rose-500">Today!</p>
          ) : (
            <p className="leading-none text-ink dark:text-cream">
              <span className="font-display text-[40px] font-semibold tabular-nums">{next.daysAway}</span>
              <span className="ml-1 text-sm font-medium text-ink-500 dark:text-cream/50">{next.daysAway === 1 ? 'day' : 'days'}</span>
            </p>
          )}
          <p className="mt-1.5 line-clamp-2 text-sm font-semibold text-ink dark:text-cream">{next.title}</p>
          <p className="text-xs text-ink-500 dark:text-cream/50">{format(next.date, 'EEE, MMM d')}</p>
        </div>
      </Link>
    </GlassCard>
  );
}

export function OnThisDayCard({ item, delay = 0 }: { item: OnThisDayMemory | null; delay?: number }) {
  if (!item) {
    return (
      <GlassCard delay={delay} className="flex h-full flex-col justify-between gap-3 p-4">
        <span className="flex h-10 w-10 items-center justify-center rounded-2xl bg-amber-100 text-amber-600 dark:bg-amber-500/15 dark:text-amber-300">
          <Images size={20} />
        </span>
        <div>
          <p className="text-sm font-semibold text-ink dark:text-cream">On this day</p>
          <p className="mt-0.5 text-xs text-ink-500 dark:text-cream/50">Photos from this date will pop up here.</p>
        </div>
      </GlassCard>
    );
  }
  return (
    <motion.div
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.35, delay, ease: [0.22, 1, 0.36, 1] }}
      className="h-full"
    >
      <Link to="/memories" className="relative block h-full min-h-[170px] overflow-hidden rounded-card shadow-glass">
        <img src={item.memory.media_url} alt={item.memory.caption ?? 'Memory'} className="absolute inset-0 h-full w-full object-cover" />
        <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-black/10 to-transparent" />
        <div className="absolute inset-x-0 bottom-0 p-3.5 text-white">
          <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-white/80">On this day</p>
          <p className="text-sm font-semibold">{item.label}</p>
          {item.memory.caption && <p className="mt-0.5 line-clamp-1 text-xs text-white/80">{item.memory.caption}</p>}
        </div>
      </Link>
    </motion.div>
  );
}

export function DailyQuestionCard({
  dq,
  partnerName,
  delay = 0
}: {
  dq: ReturnType<typeof useDailyQuestion>;
  partnerName: string;
  delay?: number;
}) {
  const [draft, setDraft] = useState('');
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (dq.unavailable) return null;

  const answered = !!dq.mine && !editing;
  const first = partnerName.split(' ')[0];

  const save = async (e: React.MouseEvent<HTMLButtonElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    setSaving(true);
    setError(null);
    const { error: err } = await dq.submit(draft);
    setSaving(false);
    if (err) {
      setError(err);
      return;
    }
    if (!dq.mine) triggerHeartBurst(rect.left + rect.width / 2, rect.top);
    setEditing(false);
  };

  return (
    <GlassCard delay={delay} className="relative overflow-hidden">
      <div className="pointer-events-none absolute -right-10 -top-10 h-32 w-32 rounded-full bg-rose-300/30 blur-2xl dark:bg-rose-500/20" />
      <div className="relative">
        <div className="flex items-center gap-2">
          <MessageCircleHeart size={18} className="text-rose-500" />
          <span className="text-[11px] font-semibold uppercase tracking-[0.08em] text-rose-500">Daily question</span>
        </div>
        <p className="mt-2 font-display text-lg leading-snug text-ink dark:text-cream">{dq.question}</p>

        {dq.loading ? (
          <div className="mt-4 flex justify-center text-rose-400">
            <Spinner size={18} />
          </div>
        ) : answered ? (
          <div className="mt-4 space-y-2.5">
            <div className="rounded-2xl bg-white/70 p-3 dark:bg-white/5">
              <div className="flex items-center justify-between">
                <p className="text-[11px] font-semibold text-ink-500 dark:text-cream/50">You</p>
                <button
                  onClick={() => {
                    setDraft(dq.mine?.answer ?? '');
                    setEditing(true);
                  }}
                  className="rounded-full p-1 text-ink-500 active:bg-ink/5 dark:text-cream/50"
                  aria-label="Edit your answer"
                >
                  <Pencil size={13} />
                </button>
              </div>
              <p className="mt-0.5 whitespace-pre-wrap text-sm text-ink dark:text-cream">{dq.mine?.answer}</p>
            </div>
            <AnimatePresence mode="wait">
              {dq.theirs ? (
                <motion.div
                  key="theirs"
                  initial={{ opacity: 0, rotateX: -60 }}
                  animate={{ opacity: 1, rotateX: 0 }}
                  transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
                  className="rounded-2xl bg-rose-500/10 p-3 dark:bg-rose-500/15"
                >
                  <p className="text-[11px] font-semibold text-rose-600 dark:text-rose-300">{first}</p>
                  <p className="mt-0.5 whitespace-pre-wrap text-sm text-ink dark:text-cream">{dq.theirs.answer}</p>
                </motion.div>
              ) : (
                <motion.p key="waiting" className="flex items-center gap-2 px-1 text-xs text-ink-500 dark:text-cream/50">
                  <Sparkles size={13} className="text-rose-400" /> Waiting for {first} to answer…
                </motion.p>
              )}
            </AnimatePresence>
          </div>
        ) : (
          <div className="mt-4">
            {!dq.mine && (
              <p className="mb-2 flex items-center gap-1.5 text-xs text-ink-500 dark:text-cream/50">
                {dq.partnerAnswered ? (
                  <>
                    <Lock size={12} className="text-rose-400" /> {first} answered — reply to see their answer
                  </>
                ) : (
                  <>Answer first and {first} will see it once they reply too.</>
                )}
              </p>
            )}
            <textarea
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              rows={2}
              maxLength={1000}
              placeholder="Your answer…"
              className="input-field resize-none"
            />
            {error && <p className="mt-1.5 text-xs text-rose-600">{error}</p>}
            <div className="mt-2.5 flex justify-end gap-2">
              {editing && (
                <button onClick={() => setEditing(false)} className="rounded-pill px-4 py-2 text-sm font-medium text-ink-500 dark:text-cream/60">
                  Cancel
                </button>
              )}
              <button
                onClick={save}
                disabled={!draft.trim() || saving}
                className={cx('btn-primary px-5 py-2.5 text-sm', saving && 'opacity-70')}
              >
                {saving ? <Spinner size={14} /> : dq.mine ? 'Update' : 'Share answer'}
              </button>
            </div>
          </div>
        )}
      </div>
    </GlassCard>
  );
}
