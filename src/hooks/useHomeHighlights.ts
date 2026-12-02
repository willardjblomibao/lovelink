import { useEffect, useState } from 'react';
import { addYears, differenceInCalendarDays, differenceInCalendarMonths, format, parseISO, setYear, startOfDay } from 'date-fns';
import { supabase } from '@/lib/supabase';
import type { Couple, CoupleEvent, Memory } from '@/types';

export interface NextDate {
  title: string;
  date: Date;
  daysAway: number;
  kind: CoupleEvent['event_type'];
}

export interface OnThisDayMemory {
  memory: Memory;
  label: string; // "1 year ago", "3 months ago"
}

/** The next time an event happens, counting yearly ones forward to this/next year. */
function nextOccurrence(ev: { event_date: string; is_recurring_yearly: boolean }, today: Date): Date | null {
  const base = startOfDay(parseISO(ev.event_date));
  if (!ev.is_recurring_yearly) return base >= today ? base : null;
  let d = setYear(base, today.getFullYear());
  if (d < today) d = addYears(d, 1);
  return d;
}

/**
 * Data for the living Home: the soonest upcoming calendar event (yearly ones
 * included, plus the anniversary) and a memory from this same day in a past
 * month or year.
 */
export function useHomeHighlights(couple: Couple | null) {
  const [nextDate, setNextDate] = useState<NextDate | null>(null);
  const [onThisDay, setOnThisDay] = useState<OnThisDayMemory | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!couple?.id) return;
    let cancelled = false;
    const today = startOfDay(new Date());

    Promise.all([
      supabase.from('events').select('*').eq('couple_id', couple.id),
      supabase
        .from('memories')
        .select('*')
        .eq('couple_id', couple.id)
        .order('created_at', { ascending: false })
        .limit(500)
    ]).then(([evRes, memRes]) => {
      if (cancelled) return;

      // ---- Next date ----
      const candidates: NextDate[] = [];
      for (const ev of (evRes.data ?? []) as CoupleEvent[]) {
        const d = nextOccurrence(ev, today);
        if (d) candidates.push({ title: ev.title, date: d, daysAway: differenceInCalendarDays(d, today), kind: ev.event_type });
      }
      const hasAnniversaryEvent = candidates.some((c) => c.kind === 'anniversary');
      if (couple.anniversary_date && !hasAnniversaryEvent) {
        const d = nextOccurrence({ event_date: couple.anniversary_date, is_recurring_yearly: true }, today);
        if (d) {
          const years = d.getFullYear() - parseISO(couple.anniversary_date).getFullYear();
          candidates.push({
            title: years > 0 ? `Our ${years}${ordinal(years)} anniversary` : 'Our anniversary',
            date: d,
            daysAway: differenceInCalendarDays(d, today),
            kind: 'anniversary'
          });
        }
      }
      candidates.sort((a, b) => a.daysAway - b.daysAway);
      setNextDate(candidates[0] ?? null);

      // ---- On this day ----
      const todayDay = today.getDate();
      const matches = ((memRes.data ?? []) as Memory[])
        .filter((m) => m.media_type === 'photo')
        .map((m) => ({ m, when: startOfDay(parseISO(m.taken_at ?? m.created_at)) }))
        .filter(({ when }) => when < today && when.getDate() === todayDay);
      // Prefer the oldest anniversary of the day: a year ago beats a month ago.
      matches.sort((a, b) => a.when.getTime() - b.when.getTime());
      const pick = matches[0];
      if (pick) {
        const months = differenceInCalendarMonths(today, pick.when);
        const label =
          months >= 12 && months % 12 === 0
            ? `${months / 12} year${months === 12 ? '' : 's'} ago today`
            : months >= 1
              ? `${months} month${months === 1 ? '' : 's'} ago today`
              : format(pick.when, 'MMM d');
        setOnThisDay({ memory: pick.m, label });
      } else {
        setOnThisDay(null);
      }
      setLoading(false);
    });

    return () => {
      cancelled = true;
    };
  }, [couple?.id, couple?.anniversary_date]);

  return { nextDate, onThisDay, loading };
}

function ordinal(n: number) {
  const s = ['th', 'st', 'nd', 'rd'];
  const v = n % 100;
  return s[(v - 20) % 10] || s[v] || s[0];
}
