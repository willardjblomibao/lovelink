import { motion } from 'framer-motion';
import { Link } from 'react-router-dom';
import { Settings as SettingsIcon, Flame, Heart } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { useCouple } from '@/context/CoupleContext';
import { useMood } from '@/hooks/useMood';
import { useMoodStreak } from '@/hooks/useMoodStreak';
import { useDailyQuestion } from '@/hooks/useDailyQuestion';
import { useHomeHighlights } from '@/hooks/useHomeHighlights';
import { Avatar } from '@/components/ui/Avatar';
import { GlassCard } from '@/components/ui/GlassCard';
import { TogetherCounter } from '@/components/home/TogetherCounter';
import { DailyQuote } from '@/components/home/DailyQuote';
import { PresenceBadge } from '@/components/home/PresenceBadge';
import { MoodStatusRow } from '@/components/home/MoodStatusRow';
import { NextDateCard, OnThisDayCard, DailyQuestionCard } from '@/components/home/HomeCards';
import { FloatingHearts } from '@/components/effects/FloatingHearts';
import { BottomNav } from '@/components/ui/BottomNav';

function greeting() {
  const h = new Date().getHours();
  if (h < 5) return 'Up late,';
  if (h < 12) return 'Good morning,';
  if (h < 18) return 'Good afternoon,';
  return 'Good evening,';
}

export default function Home() {
  const { profile } = useAuth();
  const { couple, partner, loading } = useCouple();
  const { latestFor } = useMood(couple?.id ?? null);
  const streak = useMoodStreak(couple?.id ?? null, couple?.boyfriend_id, couple?.girlfriend_id);
  const dq = useDailyQuestion(couple?.id ?? null, profile?.id ?? null, partner?.id ?? null);
  const { nextDate, onThisDay } = useHomeHighlights(couple);

  return (
    <div className="aurora relative min-h-screen pb-32">
      <FloatingHearts count={4} />

      <div className="safe-top flex items-center justify-between px-5 pb-2 pt-5">
        <div>
          <p className="text-sm text-ink-500 dark:text-cream/50">{greeting()}</p>
          <h1 className="font-display text-2xl text-ink dark:text-cream">{profile?.display_name?.split(' ')[0]}</h1>
        </div>
        <Link
          to="/settings"
          className="rounded-full border border-white/60 bg-white/60 p-2.5 shadow-soft backdrop-blur dark:border-white/10 dark:bg-white/10"
          aria-label="Settings"
        >
          <SettingsIcon size={20} className="text-ink-700 dark:text-cream" />
        </Link>
      </div>

      <div className="relative z-10 space-y-4 px-5 pt-3">
        {/* Couple hero */}
        <GlassCard className="relative flex flex-col items-center gap-4 overflow-hidden py-7">
          <div className="pointer-events-none absolute -top-16 left-1/2 h-40 w-64 -translate-x-1/2 rounded-full bg-rose-300/40 blur-3xl dark:bg-rose-500/20" />
          <div className="relative flex items-center">
            <Avatar name={profile?.display_name ?? '?'} src={profile?.avatar_url} size={68} ring online={profile?.is_online} />
            <motion.span
              animate={{ scale: [1, 1.25, 1] }}
              transition={{ repeat: Infinity, duration: 1.8 }}
              className="z-10 -mx-3 flex h-9 w-9 items-center justify-center rounded-full bg-white shadow-glass dark:bg-charcoal-200"
            >
              <Heart size={18} className="fill-rose-500 text-rose-500" />
            </motion.span>
            <Avatar name={partner?.display_name ?? 'Partner'} src={partner?.avatar_url} size={68} ring online={partner?.is_online} />
          </div>

          {!loading && !partner && (
            <Link to="/link-partner" className="relative text-sm font-medium text-rose-500">
              Link your partner to unlock the full experience →
            </Link>
          )}

          {partner && (
            <div className="relative flex flex-col items-center gap-2.5">
              <TogetherCounter since={couple?.anniversary_date ?? couple?.connected_at ?? null} />
              <div className="flex flex-wrap items-center justify-center gap-2">
                <PresenceBadge online={partner.is_online} name={partner.display_name} />
                {streak > 1 && (
                  <span className="flex items-center gap-1 rounded-pill bg-amber-100 px-3 py-1 text-xs font-medium text-amber-700 dark:bg-amber-500/10 dark:text-amber-300">
                    <Flame size={13} /> {streak}-day streak
                  </span>
                )}
              </div>
            </div>
          )}
        </GlassCard>

        {partner && (
          <>
            <GlassCard delay={0.04}>
              <MoodStatusRow
                myName={profile?.display_name ?? 'You'}
                partnerName={partner.display_name}
                myMood={profile ? latestFor(profile.id) : null}
                partnerMood={latestFor(partner.id)}
              />
            </GlassCard>

            <div className="grid grid-cols-2 gap-3">
              <NextDateCard next={nextDate} delay={0.08} />
              <OnThisDayCard item={onThisDay} delay={0.12} />
            </div>

            <DailyQuestionCard dq={dq} partnerName={partner.display_name} delay={0.16} />
          </>
        )}

        <GlassCard delay={0.2}>
          <DailyQuote couple={couple} />
        </GlassCard>

        <p className="pb-2 pt-1 text-center text-xs text-ink-500/80 dark:text-cream/40">
          More in{' '}
          <Link to="/more" className="font-semibold text-rose-500">
            More
          </Link>
          : mood, study, bucket list, locket, surprises & find partner
        </p>
      </div>

      <BottomNav />
    </div>
  );
}
