import { useCallback, useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { questionForDate, todayKey } from '@/lib/dailyQuestions';
import type { DailyAnswer } from '@/types';

/**
 * Today's Daily Question for the couple. The database only returns your
 * partner's answer once you've answered yourself; `partnerAnswered` comes
 * from a status function so we can say "they've answered" without
 * revealing what they wrote.
 */
export function useDailyQuestion(coupleId: string | null, myId: string | null, partnerId: string | null) {
  const date = todayKey();
  const question = questionForDate(date);
  const [mine, setMine] = useState<DailyAnswer | null>(null);
  const [theirs, setTheirs] = useState<DailyAnswer | null>(null);
  const [partnerAnswered, setPartnerAnswered] = useState(false);
  const [loading, setLoading] = useState(true);
  const [unavailable, setUnavailable] = useState(false);

  const load = useCallback(async () => {
    if (!coupleId || !myId) return;
    const [{ data, error }, status] = await Promise.all([
      supabase.from('daily_answers').select('*').eq('couple_id', coupleId).eq('question_date', date),
      supabase.rpc('daily_answer_status', { p_date: date })
    ]);
    if (error) {
      // Table missing → migration 0008 not run yet. Hide the card quietly.
      setUnavailable(true);
      setLoading(false);
      return;
    }
    const rows = (data ?? []) as DailyAnswer[];
    setMine(rows.find((r) => r.user_id === myId) ?? null);
    setTheirs(rows.find((r) => r.user_id !== myId) ?? null);
    const statusRows = (status.data ?? []) as { user_id: string; answered: boolean }[];
    setPartnerAnswered(statusRows.some((r) => r.user_id !== myId && r.answered) || rows.some((r) => r.user_id !== myId));
    setLoading(false);
  }, [coupleId, myId, date]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    if (!coupleId) return;
    const channel = supabase
      .channel(`daily_answers:${coupleId}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'daily_answers', filter: `couple_id=eq.${coupleId}` },
        () => load()
      )
      .subscribe();
    return () => {
      supabase.removeChannel(channel);
    };
  }, [coupleId, load]);

  const submit = async (answer: string) => {
    if (!coupleId || !myId || !answer.trim()) return { error: 'Write an answer first.' };
    const { error } = await supabase.from('daily_answers').upsert(
      {
        couple_id: coupleId,
        user_id: myId,
        question_date: date,
        answer: answer.trim(),
        updated_at: new Date().toISOString()
      },
      { onConflict: 'couple_id,user_id,question_date' }
    );
    if (error) return { error: error.message };
    await load();
    return { error: null };
  };

  return { date, question, mine, theirs, partnerAnswered, loading, unavailable, submit, partnerId };
}
