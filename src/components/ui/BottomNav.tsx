import { useState, type MouseEvent } from 'react';
import { NavLink } from 'react-router-dom';
import { Home, MessageCircle, Images, Sparkles, Heart } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { cx } from '@/lib/utils';
import { supabase } from '@/lib/supabase';
import { useNotifications } from '@/context/NotificationContext';
import { useAuth } from '@/context/AuthContext';
import { useCouple } from '@/context/CoupleContext';
import { triggerHeartBurst } from '@/components/effects/HeartBurst';

const left = [
  { to: '/home', label: 'Home', icon: Home },
  { to: '/notes', label: 'Chats', icon: MessageCircle }
];
const right = [
  { to: '/memories', label: 'Memories', icon: Images },
  { to: '/more', label: 'More', icon: Sparkles }
];

function Tab({ to, label, icon: Icon, badge }: { to: string; label: string; icon: typeof Home; badge?: number }) {
  return (
    <NavLink to={to} className="relative flex flex-1 flex-col items-center gap-1 py-1.5">
      {({ isActive }) => (
        <>
          {isActive && (
            <motion.span
              layoutId="nav-pill"
              className="absolute inset-x-3 -top-0.5 bottom-0 rounded-2xl bg-rose-500/10 dark:bg-rose-400/10"
              transition={{ type: 'spring', stiffness: 380, damping: 30 }}
            />
          )}
          <span className="relative">
            <Icon
              size={22}
              strokeWidth={isActive ? 2.4 : 1.8}
              className={cx('transition-colors', isActive ? 'text-rose-500' : 'text-ink-500 dark:text-cream/50')}
            />
            {!!badge && badge > 0 && (
              <motion.span
                initial={{ scale: 0 }}
                animate={{ scale: 1 }}
                className="absolute -right-1.5 -top-1.5 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-rose-500 px-1 text-[9px] font-bold text-white ring-2 ring-white dark:ring-charcoal-100"
              >
                {badge > 9 ? '9+' : badge}
              </motion.span>
            )}
          </span>
          <span
            className={cx('relative text-[11px] font-medium', isActive ? 'text-rose-500' : 'text-ink-500 dark:text-cream/50')}
          >
            {label}
          </span>
        </>
      )}
    </NavLink>
  );
}

/**
 * Bottom bar with a raised heart in the middle: one tap sends your partner
 * a "Thinking of you 💗" message from any screen.
 */
export function BottomNav() {
  const { unreadChats } = useNotifications();
  const { profile } = useAuth();
  const { couple, partner } = useCouple();
  const [sent, setSent] = useState<'idle' | 'sending' | 'sent' | 'error'>('idle');

  const sendLove = async (e: MouseEvent<HTMLButtonElement>) => {
    if (!couple?.id || !profile?.id || !partner || sent === 'sending') return;
    const rect = e.currentTarget.getBoundingClientRect();
    triggerHeartBurst(rect.left + rect.width / 2, rect.top);
    navigator.vibrate?.([10, 40, 10]);
    setSent('sending');
    const { error } = await supabase.from('messages').insert({
      couple_id: couple.id,
      sender_id: profile.id,
      content: 'Thinking of you 💗',
      delivered_at: new Date().toISOString()
    });
    setSent(error ? 'error' : 'sent');
    setTimeout(() => setSent('idle'), 2200);
  };

  const partnerFirst = partner?.display_name?.split(' ')[0];

  return (
    <>
      <AnimatePresence>
        {(sent === 'sent' || sent === 'error') && (
          <motion.div
            initial={{ opacity: 0, y: 12, scale: 0.95 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 8 }}
            className="fixed bottom-28 left-1/2 z-50 -translate-x-1/2 whitespace-nowrap rounded-pill bg-ink px-4 py-2 text-sm font-medium text-cream shadow-glass dark:bg-cream dark:text-ink"
            role="status"
          >
            {sent === 'sent' ? `Sent to ${partnerFirst} 💗` : "Couldn't send. Try again"}
          </motion.div>
        )}
      </AnimatePresence>

      <nav className="safe-bottom fixed bottom-0 left-0 right-0 z-40">
        <div className="mx-auto max-w-md px-3 pb-2">
          <div className="relative flex items-end rounded-[26px] border border-white/60 bg-white/75 px-2 pb-1.5 pt-2 shadow-glass backdrop-blur-glass dark:border-white/10 dark:bg-charcoal-100/85 dark:shadow-glass-dark">
            {left.map((t) => (
              <Tab key={t.to} {...t} badge={t.to === '/notes' ? unreadChats : undefined} />
            ))}

            <div className="flex w-[72px] shrink-0 justify-center">
              <motion.button
                onClick={sendLove}
                disabled={!partner}
                whileTap={{ scale: 0.86 }}
                className="-mt-8 flex h-[60px] w-[60px] items-center justify-center rounded-full bg-gradient-to-br from-rose-400 via-rose-500 to-[#E35D8E] text-white shadow-[0_10px_24px_-6px_rgba(232,116,143,0.7)] ring-4 ring-cream disabled:opacity-60 dark:ring-charcoal"
                aria-label={partner ? `Send ${partnerFirst} a "thinking of you"` : 'Link your partner first'}
                title={partner ? `Thinking of you → ${partnerFirst}` : undefined}
              >
                <motion.span
                  animate={sent === 'sent' ? { scale: [1, 1.4, 1] } : { scale: [1, 1.08, 1] }}
                  transition={sent === 'sent' ? { duration: 0.5 } : { repeat: Infinity, duration: 2.4, ease: 'easeInOut' }}
                  className="flex"
                >
                  <Heart size={26} className="fill-white" />
                </motion.span>
              </motion.button>
            </div>

            {right.map((t) => (
              <Tab key={t.to} {...t} />
            ))}
          </div>
        </div>
      </nav>
    </>
  );
}
