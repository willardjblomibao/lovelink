import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { idbGet, idbSet, isNetworkError, isOnline } from '@/lib/offline';
import type { LoveNote } from '@/types';

/**
 * Chat that keeps working offline.
 *
 * - The last 200 messages are saved on this device, so the chat opens
 *   (and can be read) with no internet.
 * - Messages you send go into an outbox first, also saved on the device.
 *   They show straight away with a clock, and are delivered automatically,
 *   in order, as soon as there's a connection, even after closing the app.
 *   Photos wait in the outbox too and upload once you're back online.
 * - Each queued message has its own id, so a retry can never post it twice.
 */

interface OutboxItem {
  id: string;
  content: string;
  replyToId: string | null;
  createdAt: string;
  /** A photo picked while offline, uploaded when we're back. */
  imageBlob?: Blob | null;
  imageType?: string | null;
  /** Set once the photo has been uploaded. */
  imageUrl?: string | null;
  /** The server refused it (not a connection problem). */
  error?: string | null;
}

const CACHE_LIMIT = 200;
const cacheKey = (c: string) => `chat:${c}:messages`;
const outboxKey = (c: string) => `chat:${c}:outbox`;
const reactKey = (c: string) => `chat:${c}:reactions`;

function friendlyError(message: string) {
  if (/image_url|reply_to_id/.test(message)) return 'Photos and replies need the latest database update (migration 0008).';
  if (/bucket/i.test(message)) return 'Photo sharing needs migration 0008.';
  return message;
}

export function useMessages(coupleId: string | null, myId: string | null) {
  const [messages, setMessages] = useState<LoveNote[]>([]);
  const [outbox, setOutbox] = useState<OutboxItem[]>([]);
  const [loading, setLoading] = useState(true);
  const outboxRef = useRef<OutboxItem[]>([]);
  const pendingReactions = useRef<Record<string, string | null>>({});
  const flushing = useRef(false);
  const previews = useRef(new Map<string, string>());

  const saveOutbox = useCallback(
    (next: OutboxItem[]) => {
      outboxRef.current = next;
      setOutbox(next);
      if (coupleId) idbSet(outboxKey(coupleId), next);
    },
    [coupleId]
  );

  const mergeServer = useCallback((rows: LoveNote[]) => {
    setMessages((prev) => {
      const map = new Map(prev.map((m) => [m.id, m]));
      for (const r of rows) map.set(r.id, r);
      return [...map.values()].sort((a, b) => a.created_at.localeCompare(b.created_at)).slice(-CACHE_LIMIT);
    });
  }, []);

  // ---------- Open instantly from the device, then refresh from the server ----------
  const load = useCallback(async () => {
    if (!coupleId) return;
    const { data, error } = await supabase
      .from('messages')
      .select('*')
      .eq('couple_id', coupleId)
      .order('created_at', { ascending: false })
      .limit(CACHE_LIMIT);
    if (!error && data) {
      setMessages((data as LoveNote[]).reverse());
    }
    setLoading(false);
  }, [coupleId]);

  useEffect(() => {
    if (!coupleId) return;
    let cancelled = false;
    setLoading(true);
    Promise.all([
      idbGet<LoveNote[]>(cacheKey(coupleId)),
      idbGet<OutboxItem[]>(outboxKey(coupleId)),
      idbGet<Record<string, string | null>>(reactKey(coupleId))
    ]).then(([cached, queued, reacts]) => {
      if (cancelled) return;
      if (cached?.length) {
        setMessages((prev) => (prev.length ? prev : cached));
        setLoading(false);
      }
      outboxRef.current = queued ?? [];
      setOutbox(queued ?? []);
      pendingReactions.current = reacts ?? {};
      load().then(() => flush());
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [coupleId, load]);

  // Keep the device copy up to date.
  useEffect(() => {
    if (!coupleId || messages.length === 0) return;
    const t = setTimeout(() => idbSet(cacheKey(coupleId), messages.slice(-CACHE_LIMIT)), 400);
    return () => clearTimeout(t);
  }, [messages, coupleId]);

  // ---------- Deliver the outbox ----------
  const flush = useCallback(async () => {
    if (!coupleId || !myId || flushing.current || !isOnline()) return;
    flushing.current = true;
    // Returns false when we should stop (no connection).
    const runOnce = async (): Promise<boolean> => {
      // Reactions made offline.
      for (const [messageId, emoji] of Object.entries(pendingReactions.current)) {
        const { error } = await supabase.from('messages').update({ reaction: emoji }).eq('id', messageId);
        if (error && isNetworkError(error)) return false;
        delete pendingReactions.current[messageId];
        idbSet(reactKey(coupleId), pendingReactions.current);
      }

      for (const item of [...outboxRef.current]) {
        if (item.error) continue; // waiting for the user to tap Retry

        let imageUrl = item.imageUrl ?? null;
        if (item.imageBlob && !imageUrl) {
          const ext = (item.imageType?.split('/')[1] || 'jpg').replace('jpeg', 'jpg');
          const path = `${coupleId}/${item.id}.${ext}`;
          const { error: upErr } = await supabase.storage
            .from('chat')
            .upload(path, item.imageBlob, { contentType: item.imageType ?? 'image/jpeg', upsert: true });
          if (upErr) {
            if (isNetworkError(upErr)) return false;
            saveOutbox(outboxRef.current.map((o) => (o.id === item.id ? { ...o, error: friendlyError(upErr.message) } : o)));
            continue;
          }
          imageUrl = supabase.storage.from('chat').getPublicUrl(path).data.publicUrl;
          saveOutbox(outboxRef.current.map((o) => (o.id === item.id ? { ...o, imageUrl, imageBlob: null } : o)));
        }

        const row: Record<string, unknown> = {
          id: item.id,
          couple_id: coupleId,
          sender_id: myId,
          content: item.content,
          delivered_at: new Date().toISOString()
        };
        // Only send the newer columns when used, so plain text works before 0008.
        if (imageUrl) row.image_url = imageUrl;
        if (item.replyToId) row.reply_to_id = item.replyToId;

        const { data, error } = await supabase.from('messages').insert(row).select().single();
        if (error && isNetworkError(error)) return false; // still offline: try again later
        // 23505 = already saved by an earlier attempt whose reply got lost.
        if (error && error.code !== '23505') {
          console.error('LoveLink: failed to send message', error);
          saveOutbox(outboxRef.current.map((o) => (o.id === item.id ? { ...o, error: friendlyError(error.message) } : o)));
          continue;
        }
        if (data) mergeServer([data as LoveNote]);
        saveOutbox(outboxRef.current.filter((o) => o.id !== item.id));
        const url = previews.current.get(item.id);
        if (url) {
          previews.current.delete(item.id);
          setTimeout(() => URL.revokeObjectURL(url), 5000);
        }
      }
      return true;
    };
    try {
      // Keep going while new messages get queued during a pass.
      while ((await runOnce()) && outboxRef.current.some((o) => !o.error)) {
        /* loop */
      }
    } finally {
      flushing.current = false;
    }
  }, [coupleId, myId, mergeServer, saveOutbox]);

  // Back online, app reopened, or every 20 s while something is waiting.
  useEffect(() => {
    if (!coupleId) return;
    const onOnline = () => {
      load();
      flush();
    };
    const onVisible = () => {
      if (document.visibilityState === 'visible') onOnline();
    };
    window.addEventListener('online', onOnline);
    document.addEventListener('visibilitychange', onVisible);
    const timer = setInterval(() => {
      if (outboxRef.current.some((o) => !o.error) || Object.keys(pendingReactions.current).length) flush();
    }, 20_000);
    return () => {
      window.removeEventListener('online', onOnline);
      document.removeEventListener('visibilitychange', onVisible);
      clearInterval(timer);
    };
  }, [coupleId, load, flush]);

  // ---------- Live updates ----------
  useEffect(() => {
    if (!coupleId) return;
    const channel = supabase
      .channel(`messages:${coupleId}`)
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'messages', filter: `couple_id=eq.${coupleId}` },
        (payload) => mergeServer([payload.new as LoveNote])
      )
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'messages', filter: `couple_id=eq.${coupleId}` },
        (payload) => mergeServer([payload.new as LoveNote])
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [coupleId, mergeServer]);

  // Mark partner messages as seen (only when we can reach the server).
  useEffect(() => {
    if (!coupleId || !myId || !isOnline()) return;
    const unseen = messages.filter((m) => m.sender_id !== myId && !m.seen_at);
    if (unseen.length === 0) return;
    supabase
      .from('messages')
      .update({ seen_at: new Date().toISOString() })
      .in(
        'id',
        unseen.map((m) => m.id)
      )
      .then(() => {});
  }, [messages, coupleId, myId]);

  // ---------- What the chat shows: sent messages + the outbox ----------
  const all = useMemo<LoveNote[]>(() => {
    if (!coupleId || !myId || outbox.length === 0) return messages;
    const sentIds = new Set(messages.map((m) => m.id));
    const queued = outbox
      .filter((o) => !sentIds.has(o.id))
      .map<LoveNote>((o) => {
        let image = o.imageUrl ?? null;
        if (!image && o.imageBlob) {
          image = previews.current.get(o.id) ?? URL.createObjectURL(o.imageBlob);
          previews.current.set(o.id, image);
        }
        return {
          id: o.id,
          couple_id: coupleId,
          sender_id: myId,
          content: o.content,
          delivered_at: null,
          seen_at: null,
          reaction: null,
          image_url: image,
          reply_to_id: o.replyToId,
          created_at: o.createdAt,
          pending: true,
          failed: o.error ?? null
        } as LoveNote;
      });
    // Queued messages always sit at the bottom, in the order written.
    return [...messages, ...queued];
  }, [messages, outbox, coupleId, myId]);

  // ---------- Actions ----------
  const sendMessage = async (
    content: string,
    opts: { imageFile?: File | null; replyToId?: string | null } = {}
  ) => {
    const text = content.trim();
    if (!coupleId || !myId || (!text && !opts.imageFile)) return { error: 'Nothing to send.' };
    if (opts.imageFile) {
      if (!opts.imageFile.type.startsWith('image/')) return { error: 'Please choose a photo.' };
      if (opts.imageFile.size > 15 * 1024 * 1024) return { error: 'That photo is over 15 MB.' };
    }
    const item: OutboxItem = {
      id: crypto.randomUUID(),
      content: text,
      replyToId: opts.replyToId ?? null,
      createdAt: new Date().toISOString(),
      imageBlob: opts.imageFile ?? null,
      imageType: opts.imageFile?.type ?? null
    };
    saveOutbox([...outboxRef.current, item]);
    flush();
    return { error: null };
  };

  /** Try a refused message again. */
  const retry = (id: string) => {
    saveOutbox(outboxRef.current.map((o) => (o.id === id ? { ...o, error: null } : o)));
    flush();
  };

  /** Remove a queued or refused message without sending it. */
  const discard = (id: string) => {
    saveOutbox(outboxRef.current.filter((o) => o.id !== id));
  };

  /** Sets your reaction on a message; reacting with the same emoji again removes it. */
  const react = async (messageId: string, emoji: string) => {
    if (outboxRef.current.some((o) => o.id === messageId)) return; // not sent yet
    const current = messages.find((m) => m.id === messageId)?.reaction;
    const normalized = current === 'heart' ? '❤️' : current;
    const next = normalized === emoji ? null : emoji;
    setMessages((prev) => prev.map((m) => (m.id === messageId ? { ...m, reaction: next } : m)));
    const { error } = isOnline()
      ? await supabase.from('messages').update({ reaction: next }).eq('id', messageId)
      : { error: { message: 'offline' } };
    if (error && isNetworkError(error) && coupleId) {
      pendingReactions.current[messageId] = next;
      idbSet(reactKey(coupleId), pendingReactions.current);
    }
  };

  return {
    messages: all,
    loading,
    queuedCount: outbox.filter((o) => !o.error).length,
    sendMessage,
    retry,
    discard,
    react
  };
}

export function useTypingIndicator(coupleId: string | null, myId: string | null) {
  const [partnerTyping, setPartnerTyping] = useState(false);

  useEffect(() => {
    if (!coupleId) return;
    const channel = supabase
      .channel(`typing:${coupleId}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'typing_status', filter: `couple_id=eq.${coupleId}` },
        (payload) => {
          const row = payload.new as { user_id: string; is_typing: boolean };
          if (row.user_id !== myId) setPartnerTyping(row.is_typing);
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [coupleId, myId]);

  const setTyping = useCallback(
    async (isTyping: boolean) => {
      if (!coupleId || !myId) return;
      await supabase
        .from('typing_status')
        .upsert({ couple_id: coupleId, user_id: myId, is_typing: isTyping, updated_at: new Date().toISOString() });
    },
    [coupleId, myId]
  );

  return { partnerTyping, setTyping };
}
