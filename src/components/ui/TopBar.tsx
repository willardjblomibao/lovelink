import { ChevronLeft, Moon, Sun } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useTheme } from '@/context/ThemeContext';
import type { ReactNode } from 'react';

export function TopBar({
  title,
  subtitle,
  showBack,
  right
}: {
  title: string;
  /** Small line under the title, e.g. "Online now". */
  subtitle?: string;
  showBack?: boolean;
  right?: ReactNode;
}) {
  const navigate = useNavigate();
  const { theme, toggleTheme } = useTheme();

  return (
    <header className="safe-top sticky top-0 z-30 flex items-center justify-between border-b border-white/40 bg-cream/60 px-5 pb-3 pt-4 backdrop-blur-glass dark:border-white/5 dark:bg-charcoal/60">
      <div className="flex w-10 items-center">
        {showBack && (
          <button
            onClick={() => navigate(-1)}
            className="-ml-2 rounded-full p-2 text-ink-700 active:bg-ink/5 dark:text-cream dark:active:bg-white/10"
            aria-label="Go back"
          >
            <ChevronLeft size={22} />
          </button>
        )}
      </div>
      <div className="min-w-0 flex-1 px-2 text-center">
        <h1 className="truncate font-display text-lg font-medium leading-tight text-ink dark:text-cream">{title}</h1>
        {subtitle && (
          <p
            className={
              'mt-0.5 text-[11px] font-medium ' +
              (subtitle === 'Online now' || subtitle === 'typing…' ? 'text-emerald-600 dark:text-emerald-400' : 'text-ink-500 dark:text-cream/50')
            }
          >
            {subtitle}
          </p>
        )}
      </div>
      <div className="flex min-w-10 items-center justify-end">
        {right ?? (
          <button
            onClick={toggleTheme}
            className="rounded-full p-2 text-ink-700 active:bg-ink/5 dark:text-cream dark:active:bg-white/10"
            aria-label="Toggle theme"
          >
            {theme === 'light' ? <Moon size={20} /> : <Sun size={20} />}
          </button>
        )}
      </div>
    </header>
  );
}
