import { Fragment, useEffect, useMemo, useRef, useState, type MouseEvent, type PointerEvent } from 'react';
import { motion, AnimatePresence, type PanInfo } from 'framer-motion';
import { format, isToday, isYesterday, isSameDay, differenceInMinutes } from 'date-fns';
import { Send, Check, CheckCheck, Phone, Video, ImagePlus, X, Reply, Copy, Clock, WifiOff, RotateCw, Trash2 } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { useCouple } from '@/context/CoupleContext';
import { useNotifications } from '@/context/NotificationContext';
import { useCall } from '@/context/CallContext';
import { useMessages, useTypingIndicator } from '@/hooks/useMessages';
import { TopBar } from '@/components/ui/TopBar';
import { Avatar } from '@/components/ui/Avatar';
import { Spinner } from '@/components/ui/Spinner';
import { cx, formatTime } from '@/lib/utils';
import { useOnline } from '@/lib/offline';
import { triggerHeartBurst } from '@/components/effects/HeartBurst';
import type { LoveNote } from '@/types';

const REACTIONS = ['❤️', '😂', '😮', '😢', '👍', '🔥'];
const LONG_PRESS_MS = 450;
const SWIPE_TO_REPLY_PX = 56;

function reactionEmoji(r: string | null | undefined) {
  if (!r) return null;
  return r === 'heart' ? '❤️' : r;
}

function dayLabel(iso: string) {
  const d = new Date(iso);
  if (isToday(d)) return 'Today';
  if (isYesterday(d)) return 'Yesterday';
  return format(d, d.getFullYear() === new Date().getFullYear() ? 'EEEE, MMM d' : 'MMM d, yyyy');
}

function snippet(m: LoveNote | undefined) {
  if (!m) return 'Original message';
  if (m.content) return m.content.length > 80 ? `${m.content.slice(0, 80)}…` : m.content;
  return m.image_url ? '📷 Photo' : 'Message';
}

export default function LoveNotes() {
  const { profile } = useAuth();
  const { couple, partner } = useCouple();
  const { messages, sendMessage, retry, discard, react, queuedCount } = useMessages(couple?.id ?? null, profile?.id ?? null);
  const online = useOnline();
  const { partnerTyping, setTyping } = useTypingIndicator(couple?.id ?? null, profile?.id ?? null);
  const { clearUnreadChats } = useNotifications();
  const { startCall } = useCall();

  const [draft, setDraft] = useState('');
  const [sendError, setSendError] = useState<string | null>(null);
  const [replyTo, setReplyTo] = useState<LoveNote | null>(null);
  const [actionFor, setActionFor] = useState<LoveNote | null>(null);
  const [viewing, setViewing] = useState<string | null>(null);
  const uploading = false;
  const [copied, setCopied] = useState(false);
  const bottomRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const typingTimeout = useRef<ReturnType<typeof setTimeout>>();
  const pressTimer = useRef<ReturnType<typeof setTimeout>>();
  const lastTap = useRef<{ id: string; at: number } | null>(null);

  const byId = useMemo(() => new Map(messages.map((m) => [m.id, m])), [messages]);

  // Jump to the newest message when the chat first opens; animate after that.
  const scrolledOnce = useRef(false);
  useEffect(() => {
    if (messages.length === 0) return;
    bottomRef.current?.scrollIntoView({ behavior: scrolledOnce.current ? 'smooth' : 'auto' });
    scrolledOnce.current = true;
  }, [messages.length, partnerTyping]);

  useEffect(() => {
    clearUnreadChats();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [messages.length]);

  const handleChange = (value: string) => {
    setDraft(value);
    setTyping(true);
    clearTimeout(typingTimeout.current);
    typingTimeout.current = setTimeout(() => setTyping(false), 1500);
  };

  const send = async (origin?: DOMRect) => {
    const text = draft;
    if (!text.trim()) return;
    const reply = replyTo;
    setDraft('');
    setReplyTo(null);
    setTyping(false);
    setSendError(null);
    const { error } = await sendMessage(text, { replyToId: reply?.id });
    if (error) {
      setDraft(text); // restore so nothing is lost
      setReplyTo(reply);
      setSendError(error);
    } else if (origin) {
      triggerHeartBurst(origin.left + origin.width / 2, origin.top);
    }
  };

  const handleSendClick = (e: MouseEvent<HTMLButtonElement>) => send(e.currentTarget.getBoundingClientRect());

  const handlePhoto = async (file: File) => {
    setSendError(null);
    // Anything typed goes along as the photo's caption. The photo is queued
    // like any message, so it also works offline and uploads once back online.
    const caption = draft;
    const reply = replyTo;
    setDraft('');
    setReplyTo(null);
    const { error } = await sendMessage(caption, { imageFile: file, replyToId: reply?.id });
    if (error) {
      setDraft(caption);
      setReplyTo(reply);
      setSendError(error);
    }
  };

  const startReply = (m: LoveNote) => {
    setReplyTo(m);
    setActionFor(null);
    requestAnimationFrame(() => inputRef.current?.focus());
  };

  // Long-press (or right-click) opens reactions; double-tap toggles ❤️.
  const onPressStart = (m: LoveNote) => (e: PointerEvent<HTMLDivElement>) => {
    if (m.pending) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    clearTimeout(pressTimer.current);
    pressTimer.current = setTimeout(() => {
      navigator.vibrate?.(12);
      setActionFor(m);
    }, LONG_PRESS_MS);
  };
  const onPressEnd = () => clearTimeout(pressTimer.current);
  const onTap = (m: LoveNote) => (e: MouseEvent<HTMLDivElement>) => {
    if (m.pending) return;
    const now = Date.now();
    if (lastTap.current && lastTap.current.id === m.id && now - lastTap.current.at < 320) {
      const rect = e.currentTarget.getBoundingClientRect();
      if (reactionEmoji(m.reaction) !== '❤️') triggerHeartBurst(rect.left + rect.width / 2, rect.top);
      react(m.id, '❤️');
      lastTap.current = null;
    } else {
      lastTap.current = { id: m.id, at: now };
    }
  };

  const copyText = async (m: LoveNote) => {
    try {
      await navigator.clipboard.writeText(m.content);
      setCopied(true);
      setTimeout(() => setCopied(false), 1200);
    } catch {
      /* clipboard blocked — nothing to do */
    }
    setActionFor(null);
  };

  const partnerFirst = partner?.display_name?.split(' ')[0] ?? 'your love';

  return (
    <div className="aurora flex h-screen flex-col">
      <TopBar
        title={partner ? partner.display_name : 'Chats'}
        subtitle={partner ? (!online ? 'You’re offline' : partnerTyping ? 'typing…' : partner.is_online ? 'Online now' : 'Offline') : undefined}
        showBack
        right={
          <div className="flex items-center gap-1">
            <button
              onClick={() => startCall('audio')}
              className="rounded-full p-2 text-rose-500 active:bg-rose-50 dark:active:bg-white/10"
              aria-label="Voice call"
            >
              <Phone size={19} />
            </button>
            <button
              onClick={() => startCall('video')}
              className="rounded-full p-2 text-rose-500 active:bg-rose-50 dark:active:bg-white/10"
              aria-label="Video call"
            >
              <Video size={19} />
            </button>
          </div>
        }
      />

      <AnimatePresence initial={false}>
        {(!online || queuedCount > 0) && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            className="overflow-hidden px-3"
            role="status"
          >
            <div
              className={cx(
                'mb-1 flex items-center gap-2 rounded-2xl px-3 py-2 text-xs font-medium',
                online
                  ? 'bg-rose-500/10 text-rose-700 dark:text-rose-300'
                  : 'bg-amber-500/15 text-amber-800 dark:text-amber-200'
              )}
            >
              {online ? <Spinner size={13} /> : <WifiOff size={14} className="shrink-0" />}
              <span>
                {online
                  ? `Sending ${queuedCount} waiting message${queuedCount === 1 ? '' : 's'}…`
                  : queuedCount > 0
                    ? `You’re offline. ${queuedCount} message${queuedCount === 1 ? '' : 's'} will send when you’re back online.`
                    : 'You’re offline. You can still read and write; messages send when you’re back online.'}
              </span>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <div ref={listRef} className="flex-1 overflow-y-auto overflow-x-hidden px-3 pb-3 pt-1">
        {messages.length === 0 && (
          <div className="flex h-full flex-col items-center justify-center gap-3 px-8 text-center">
            <Avatar name={partner?.display_name ?? '?'} src={partner?.avatar_url} size={72} ring />
            <p className="font-display text-lg text-ink dark:text-cream">Say hi to {partnerFirst} 💌</p>
            <p className="text-sm text-ink-500 dark:text-cream/50">
              Messages, photos and reactions show up here instantly for both of you.
            </p>
          </div>
        )}

        {messages.map((m, i) => {
          const prev = messages[i - 1];
          const next = messages[i + 1];
          const mine = m.sender_id === profile?.id;
          const newDay = !prev || !isSameDay(new Date(prev.created_at), new Date(m.created_at));
          // Group consecutive messages from the same person within 3 minutes.
          const groupedWithPrev =
            !newDay &&
            !!prev &&
            prev.sender_id === m.sender_id &&
            differenceInMinutes(new Date(m.created_at), new Date(prev.created_at)) < 3;
          const groupedWithNext =
            !!next &&
            next.sender_id === m.sender_id &&
            isSameDay(new Date(next.created_at), new Date(m.created_at)) &&
            differenceInMinutes(new Date(next.created_at), new Date(m.created_at)) < 3;
          const replied = m.reply_to_id ? byId.get(m.reply_to_id) : undefined;
          const emoji = reactionEmoji(m.reaction);
          const photoOnly = !!m.image_url && !m.content;

          return (
            <Fragment key={m.id}>
              {newDay && (
                <div className="sticky top-1 z-10 my-3 flex justify-center">
                  <span className="rounded-pill bg-white/80 px-3 py-1 text-[11px] font-semibold text-ink-500 shadow-soft backdrop-blur dark:bg-charcoal-200/90 dark:text-cream/60">
                    {dayLabel(m.created_at)}
                  </span>
                </div>
              )}
              <motion.div
                initial={{ opacity: 0, y: 8, scale: 0.98 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                className={cx('flex', mine ? 'justify-end' : 'justify-start', groupedWithPrev ? 'mt-0.5' : 'mt-3')}
              >
                {/* Swipe right to reply */}
                <motion.div
                  drag="x"
                  dragConstraints={{ left: 0, right: 0 }}
                  dragElastic={{ left: 0, right: 0.35 }}
                  dragSnapToOrigin
                  dragDirectionLock
                  onDragEnd={(_, info: PanInfo) => {
                    if (info.offset.x > SWIPE_TO_REPLY_PX && !m.pending) startReply(m);
                  }}
                  className={cx('flex max-w-[78%] flex-col', mine ? 'items-end' : 'items-start')}
                >
                  <div
                    onPointerDown={onPressStart(m)}
                    onPointerUp={onPressEnd}
                    onPointerLeave={onPressEnd}
                    onPointerCancel={onPressEnd}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      if (!m.pending) setActionFor(m);
                    }}
                    onClick={onTap(m)}
                    className={cx(
                      'relative select-none text-[15px] leading-relaxed shadow-soft',
                      photoOnly ? 'p-1' : 'px-3.5 py-2.5',
                      mine
                        ? 'bg-gradient-to-br from-rose-500 to-[#EE6A87] text-white'
                        : 'bg-white/85 text-ink backdrop-blur dark:bg-white/10 dark:text-cream',
                      'rounded-[20px]',
                      // Tighten the corner on the side that touches a neighbouring bubble.
                      mine && groupedWithPrev && 'rounded-tr-md',
                      mine && !groupedWithNext && !groupedWithPrev && 'rounded-br-md',
                      mine && groupedWithNext && 'rounded-br-md',
                      !mine && groupedWithPrev && 'rounded-tl-md',
                      !mine && !groupedWithNext && !groupedWithPrev && 'rounded-bl-md',
                      !mine && groupedWithNext && 'rounded-bl-md'
                    )}
                  >
                    {m.reply_to_id && (
                      <div
                        className={cx(
                          'mb-1.5 rounded-xl border-l-[3px] px-2.5 py-1.5 text-[13px] leading-snug',
                          photoOnly && 'mx-1 mt-1',
                          mine
                            ? 'border-white/70 bg-white/15 text-white/90'
                            : 'border-rose-400 bg-rose-50 text-ink-700 dark:bg-white/5 dark:text-cream/70'
                        )}
                      >
                        <p className={cx('text-[11px] font-semibold', mine ? 'text-white' : 'text-rose-500')}>
                          {replied ? (replied.sender_id === profile?.id ? 'You' : partnerFirst) : 'Reply'}
                        </p>
                        <p className="line-clamp-2">{snippet(replied)}</p>
                      </div>
                    )}
                    {m.image_url && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setViewing(m.image_url!);
                        }}
                        className="block w-full"
                        aria-label="Open photo"
                      >
                        <img
                          src={m.image_url}
                          alt="Photo"
                          loading="lazy"
                          draggable={false}
                          onLoad={() => {
                            // A photo finishing late grows the list; stay pinned to the
                            // bottom only if the reader was already near it.
                            const el = listRef.current;
                            if (el && el.scrollHeight - el.scrollTop - el.clientHeight < 480) {
                              bottomRef.current?.scrollIntoView({ behavior: 'auto' });
                            }
                          }}
                          className={cx(
                            'max-h-72 w-full min-w-[180px] object-cover',
                            m.content ? 'mb-2 rounded-xl' : 'rounded-[16px]'
                          )}
                        />
                      </button>
                    )}
                    {m.content && <span className="whitespace-pre-wrap break-words">{m.content}</span>}

                    {emoji && (
                      <motion.button
                        type="button"
                        initial={{ scale: 0 }}
                        animate={{ scale: 1 }}
                        transition={{ type: 'spring', stiffness: 500, damping: 18 }}
                        onClick={(e) => {
                          e.stopPropagation();
                          setActionFor(m);
                        }}
                        className={cx(
                          'absolute -bottom-3 flex h-6 min-w-6 items-center justify-center rounded-full border-2 border-cream bg-white px-1 text-[13px] leading-none shadow-soft dark:border-charcoal dark:bg-charcoal-200',
                          mine ? 'right-2' : 'left-2'
                        )}
                        aria-label={`Reaction ${emoji}. Change reaction`}
                      >
                        {emoji}
                      </motion.button>
                    )}
                  </div>
                  {!groupedWithNext || m.failed || !!m.pending !== !!next?.pending ? (
                    <div
                      className={cx(
                        'flex items-center gap-1 px-1.5 text-[11px] text-ink-500 dark:text-cream/40',
                        emoji ? 'mt-4' : 'mt-1'
                      )}
                    >
                      {m.failed ? (
                        <span className="flex items-center gap-1.5 text-rose-600 dark:text-rose-300">
                          <span>Not sent</span>
                          <button
                            type="button"
                            onClick={() => retry(m.id)}
                            className="flex items-center gap-0.5 font-semibold underline-offset-2 active:underline"
                          >
                            <RotateCw size={11} /> Retry
                          </button>
                          <button
                            type="button"
                            onClick={() => discard(m.id)}
                            className="flex items-center gap-0.5 font-semibold"
                            aria-label="Delete unsent message"
                          >
                            <Trash2 size={11} />
                          </button>
                        </span>
                      ) : m.pending ? (
                        <span className="flex items-center gap-1">
                          <Clock size={12} /> {online ? 'Sending…' : 'Waiting for internet'}
                        </span>
                      ) : (
                        <>
                          <span>{formatTime(m.created_at)}</span>
                          {mine && (m.seen_at ? <CheckCheck size={13} className="text-rose-400" /> : <Check size={13} />)}
                        </>
                      )}
                    </div>
                  ) : (
                    emoji && <div className="h-3" />
                  )}
                </motion.div>
              </motion.div>
            </Fragment>
          );
        })}

        <AnimatePresence>
          {partnerTyping && (
            <motion.div
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              className="mt-3 flex justify-start"
            >
              <div className="flex gap-1 rounded-[20px] rounded-bl-md bg-white/85 px-4 py-3 shadow-soft dark:bg-white/10">
                {[0, 1, 2].map((i) => (
                  <motion.span
                    key={i}
                    className="h-1.5 w-1.5 rounded-full bg-rose-400"
                    animate={{ y: [0, -4, 0], opacity: [0.5, 1, 0.5] }}
                    transition={{ repeat: Infinity, duration: 0.9, delay: i * 0.12 }}
                  />
                ))}
              </div>
            </motion.div>
          )}
        </AnimatePresence>
        <div ref={bottomRef} />
      </div>

      <AnimatePresence>
        {sendError && (
          <motion.div
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            className="mx-4 mb-1 flex items-start gap-2 rounded-xl bg-rose-100 px-3 py-2 text-xs text-rose-700 dark:bg-rose-500/10 dark:text-rose-300"
          >
            <span className="flex-1">Couldn't send: {sendError}</span>
            <button onClick={() => setSendError(null)} aria-label="Dismiss">
              <X size={14} />
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      <div className="safe-bottom border-t border-white/50 bg-white/75 backdrop-blur-glass dark:border-white/10 dark:bg-charcoal-100/85">
        <AnimatePresence>
          {replyTo && (
            <motion.div
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: 'auto', opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              className="overflow-hidden"
            >
              <div className="mx-3 mt-2.5 flex items-center gap-2.5 rounded-2xl border-l-[3px] border-rose-400 bg-rose-50/80 px-3 py-2 dark:bg-white/5">
                <Reply size={16} className="shrink-0 text-rose-500" />
                <div className="min-w-0 flex-1">
                  <p className="text-[11px] font-semibold text-rose-500">
                    Replying to {replyTo.sender_id === profile?.id ? 'yourself' : partnerFirst}
                  </p>
                  <p className="truncate text-[13px] text-ink-700 dark:text-cream/70">{snippet(replyTo)}</p>
                </div>
                <button
                  onClick={() => setReplyTo(null)}
                  className="rounded-full p-1 text-ink-500 active:bg-ink/5 dark:text-cream/50"
                  aria-label="Cancel reply"
                >
                  <X size={16} />
                </button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        <div className="flex items-end gap-2 px-3 py-2.5">
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) handlePhoto(f);
              e.target.value = '';
            }}
          />
          <button
            onClick={() => fileRef.current?.click()}
            disabled={uploading}
            className="mb-0.5 rounded-full p-2.5 text-rose-500 transition-colors active:bg-rose-50 disabled:opacity-50 dark:active:bg-white/10"
            aria-label="Send a photo"
          >
            {uploading ? <Spinner size={20} /> : <ImagePlus size={22} />}
          </button>
          <textarea
            ref={inputRef}
            value={draft}
            onChange={(e) => handleChange(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                send();
              }
            }}
            rows={1}
            placeholder={replyTo ? 'Write a reply…' : 'Send a little love…'}
            className="input-field max-h-28 flex-1 resize-none rounded-[22px] py-2.5"
          />
          <motion.button
            whileTap={{ scale: 0.88 }}
            onClick={handleSendClick}
            disabled={!draft.trim()}
            className="mb-0.5 rounded-full bg-gradient-to-br from-rose-500 to-[#EE6A87] p-3 text-white shadow-glass transition-opacity disabled:opacity-40"
            aria-label="Send"
          >
            <Send size={18} />
          </motion.button>
        </div>
      </div>

      {/* Long-press actions: reactions, reply, copy */}
      <AnimatePresence>
        {actionFor && (
          <motion.div
            className="fixed inset-0 z-50 flex items-end justify-center bg-ink/30 backdrop-blur-[2px] sm:items-center"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setActionFor(null)}
            role="dialog"
            aria-label="Message actions"
          >
            <motion.div
              initial={{ y: 40, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              exit={{ y: 40, opacity: 0 }}
              transition={{ type: 'spring', stiffness: 380, damping: 32 }}
              onClick={(e) => e.stopPropagation()}
              className="safe-bottom w-full max-w-md rounded-t-[28px] bg-cream p-4 shadow-glass dark:bg-charcoal-100 sm:rounded-[28px]"
            >
              <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-ink/10 dark:bg-white/15 sm:hidden" />
              <p className="mb-3 line-clamp-2 px-1 text-sm text-ink-500 dark:text-cream/50">{snippet(actionFor)}</p>
              <div className="mb-3 flex justify-between rounded-pill bg-white/80 p-1.5 shadow-soft dark:bg-white/5">
                {REACTIONS.map((r) => {
                  const active = reactionEmoji(actionFor.reaction) === r;
                  return (
                    <motion.button
                      key={r}
                      whileTap={{ scale: 1.35 }}
                      onClick={(e) => {
                        const rect = e.currentTarget.getBoundingClientRect();
                        if (r === '❤️' && !active) triggerHeartBurst(rect.left + rect.width / 2, rect.top);
                        react(actionFor.id, r);
                        setActionFor(null);
                      }}
                      className={cx(
                        'flex h-11 w-11 items-center justify-center rounded-full text-2xl transition-colors',
                        active && 'bg-rose-100 dark:bg-rose-500/20'
                      )}
                      aria-label={active ? `Remove ${r} reaction` : `React ${r}`}
                      aria-pressed={active}
                    >
                      {r}
                    </motion.button>
                  );
                })}
              </div>
              <div className="overflow-hidden rounded-2xl bg-white/80 dark:bg-white/5">
                <button
                  onClick={() => startReply(actionFor)}
                  className="flex w-full items-center gap-3 px-4 py-3.5 text-left text-[15px] text-ink active:bg-ink/5 dark:text-cream"
                >
                  <Reply size={18} className="text-rose-500" /> Reply
                </button>
                {actionFor.content && (
                  <button
                    onClick={() => copyText(actionFor)}
                    className="flex w-full items-center gap-3 border-t border-ink/5 px-4 py-3.5 text-left text-[15px] text-ink active:bg-ink/5 dark:border-white/5 dark:text-cream"
                  >
                    <Copy size={18} className="text-rose-500" /> Copy text
                  </button>
                )}
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {copied && (
          <motion.div
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            className="fixed bottom-24 left-1/2 z-50 -translate-x-1/2 rounded-pill bg-ink px-4 py-2 text-sm text-cream shadow-glass"
          >
            Copied
          </motion.div>
        )}
      </AnimatePresence>

      {/* Full-screen photo */}
      <AnimatePresence>
        {viewing && (
          <motion.div
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/90 p-4"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setViewing(null)}
            role="dialog"
            aria-label="Photo"
          >
            <button className="safe-top absolute right-4 top-4 rounded-full bg-white/15 p-2 text-white" aria-label="Close photo">
              <X size={22} />
            </button>
            <motion.img
              src={viewing}
              alt="Photo"
              initial={{ scale: 0.92 }}
              animate={{ scale: 1 }}
              className="max-h-full max-w-full rounded-2xl object-contain"
            />
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
