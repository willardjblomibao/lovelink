import { AnimatePresence, motion } from "framer-motion";
import { MapPin, Navigation } from "lucide-react";
import { useCouple } from "@/context/CoupleContext";
import { useLocationShare } from "@/context/LocationContext";
import { Avatar } from "@/components/ui/Avatar";
import { Spinner } from "@/components/ui/Spinner";

/**
 * Shows on any screen when your partner asks "where are you?" and you
 * haven't turned on auto-share. You choose: share once, or not now.
 */
export function LocationRequestSheet() {
  const { partner } = useCouple();
  const { incoming, answerIncoming, sharing, error, autoAnswered } =
    useLocationShare();
  const first = partner?.display_name?.split(" ")[0] ?? "Your partner";

  return (
    <>
      <AnimatePresence>
        {incoming && (
          <motion.div
            className="fixed inset-0 z-[90] flex items-end justify-center bg-black/30 backdrop-blur-[2px]"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => answerIncoming(false)}
          >
            <motion.div
              role="dialog"
              aria-modal="true"
              aria-labelledby="locate-req-title"
              onClick={(e) => e.stopPropagation()}
              initial={{ y: 60, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              exit={{ y: 60, opacity: 0 }}
              transition={{ type: "spring", stiffness: 380, damping: 34 }}
              className="safe-bottom w-full max-w-md rounded-t-[28px] bg-cream px-6 pb-6 pt-3 shadow-glass dark:bg-charcoal-100"
            >
              <div className="mx-auto mb-5 h-1 w-10 rounded-full bg-ink/10 dark:bg-white/15" />
              <div className="flex flex-col items-center text-center">
                <div className="relative">
                  <span className="absolute inset-0 animate-ping rounded-full bg-rose-400/30" />
                  <Avatar
                    name={partner?.display_name ?? "Partner"}
                    src={partner?.avatar_url}
                    size={64}
                    ring
                  />
                  <span className="absolute -bottom-1 -right-1 flex h-7 w-7 items-center justify-center rounded-full bg-rose-500 text-white ring-4 ring-cream dark:ring-charcoal-100">
                    <MapPin size={14} />
                  </span>
                </div>
                <h2
                  id="locate-req-title"
                  className="mt-4 font-display text-xl text-ink dark:text-cream"
                >
                  {first} is asking where you are
                </h2>
                <p className="mt-1 text-sm text-ink-500 dark:text-cream/60">
                  Share your location once, or say not now. {first} will see
                  your answer.
                </p>
                {error && (
                  <p className="mt-2 text-xs text-rose-700 dark:text-rose-300">
                    {error}
                  </p>
                )}
              </div>
              <div className="mt-6 grid grid-cols-2 gap-3">
                <button
                  onClick={() => answerIncoming(false)}
                  className="btn-secondary px-3 text-sm"
                  disabled={sharing}
                >
                  Not now
                </button>
                <button
                  onClick={() => answerIncoming(true)}
                  className="btn-primary px-3 text-sm"
                  disabled={sharing}
                >
                  {sharing ? <Spinner size={16} /> : <Navigation size={16} />}
                  {sharing ? "Sharing…" : "Share"}
                </button>
              </div>
              <p className="mt-4 text-center text-[11px] text-ink-500/80 dark:text-cream/40">
                Tip: turn on auto-share in Find Partner to answer automatically
                while LoveLink is open.
              </p>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {autoAnswered && (
          <motion.div
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 8 }}
            role="status"
            className="fixed bottom-28 left-1/2 z-[85] flex -translate-x-1/2 items-center gap-2 whitespace-nowrap rounded-pill bg-ink px-4 py-2 text-sm font-medium text-cream shadow-glass dark:bg-cream dark:text-ink"
          >
            <MapPin size={14} /> Auto-shared your location with {first}
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}
