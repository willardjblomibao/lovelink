import { useCallback, useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
import type { LoveNote } from '@/types';

export function useMessages(coupleId: string | null, myId: string | null) {
  const [messages, setMessages] = useState<LoveNote[]>([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    if (!coupleId) return;
    const { data } = await supabase
      .from('messages')
      .select('*')
      .eq('couple_id', coupleId)
      .order('created_at', { ascending: true })
      .limit(200);
    setMessages((data as LoveNote[]) ?? []);
    setLoading(false);
  }, [coupleId]);

  useEffect(() => {
    load();
  }, [load]);

  // Mark partner messages as seen once loaded / when new ones arrive while viewing.
  useEffect(() => {
    if (!coupleId || !myId) return;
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

  useEffect(() => {
    if (!coupleId) return;
    const channel = supabase
      .channel(`messages:${coupleId}`)
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'messages', filter: `couple_id=eq.${coupleId}` },
        (payload) =>
          setMessages((prev) => {
            const row = payload.new as LoveNote;
            // Ignore an event we've already applied (e.g. a reconnect replay).
            return prev.some((m) => m.id === row.id) ? prev : [...prev, row];
          })
      )
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'messages', filter: `couple_id=eq.${coupleId}` },
        (payload) =>
          setMessages((prev) => prev.map((m) => (m.id === (payload.new as LoveNote).id ? (payload.new as LoveNote) : m)))
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [coupleId]);

  const sendMessage = async (
    content: string,
    opts: { imageUrl?: string | null; replyToId?: string | null } = {}
  ) => {
    const text = content.trim();
    if (!coupleId || !myId || (!text && !opts.imageUrl)) return { error: 'Nothing to send.' };
    const row: Record<string, unknown> = {
      couple_id: coupleId,
      sender_id: myId,
      content: text,
      delivered_at: new Date().toISOString()
    };
    // Only send the new columns when used, so plain text keeps working
    // even before migration 0008 has been run.
    if (opts.imageUrl) row.image_url = opts.imageUrl;
    if (opts.replyToId) row.reply_to_id = opts.replyToId;
    const { error } = await supabase.from('messages').insert(row);
    if (error) {
      console.error('LoveLink: failed to send message', error);
      const missing = /image_url|reply_to_id/.test(error.message);
      return {
        error: missing ? 'Photos and replies need the latest database update (migration 0008).' : error.message
      };
    }
    return { error: null };
  };

  /** Uploads a photo for chat and returns its public URL. */
  const uploadImage = async (file: File) => {
    if (!coupleId) return { url: null, error: 'Not linked yet.' };
    if (!file.type.startsWith('image/')) return { url: null, error: 'Please choose a photo.' };
    if (file.size > 15 * 1024 * 1024) return { url: null, error: 'That photo is over 15 MB.' };
    const ext = (file.name.split('.').pop() || 'jpg').toLowerCase();
    const path = `${coupleId}/${crypto.randomUUID()}.${ext}`;
    const { error } = await supabase.storage.from('chat').upload(path, file, { contentType: file.type });
    if (error) {
      console.error('LoveLink: chat photo upload failed', error);
      return { url: null, error: /bucket/i.test(error.message) ? 'Photo sharing needs migration 0008.' : error.message };
    }
    const { data } = supabase.storage.from('chat').getPublicUrl(path);
    return { url: data.publicUrl, error: null };
  };

  /** Sets your reaction on a message; reacting with the same emoji again removes it. */
  const react = async (messageId: string, emoji: string) => {
    const current = messages.find((m) => m.id === messageId)?.reaction;
    const normalized = current === 'heart' ? '❤️' : current;
    const next = normalized === emoji ? null : emoji;
    setMessages((prev) => prev.map((m) => (m.id === messageId ? { ...m, reaction: next } : m)));
    await supabase.from('messages').update({ reaction: next }).eq('id', messageId);
  };

  return { messages, loading, sendMessage, uploadImage, react };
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
