'use client';

import { Moon, Sun } from 'lucide-react';
import { useEffect, useState, type ComponentProps } from 'react';
import { Toaster } from 'sonner';
import { cn } from '@/lib/utils';

export type Theme = 'dark' | 'light';

const KEY = 'najem-theme';
const EVENT = 'najem-theme-changed';

/** Runs in <head> before the page paints, so a saved light theme never flashes dark. */
export const THEME_SCRIPT = `try{if(localStorage.getItem('${KEY}')==='light')document.documentElement.dataset.theme='light'}catch(e){}`;

function current(): Theme {
  return document.documentElement.dataset.theme === 'light' ? 'light' : 'dark';
}

function useTheme(): Theme {
  const [theme, setTheme] = useState<Theme>('dark');
  useEffect(() => {
    const sync = () => setTheme(current());
    sync();
    window.addEventListener(EVENT, sync);
    return () => window.removeEventListener(EVENT, sync);
  }, []);
  return theme;
}

/** The ☀️ / 🌙 switch. The choice is kept on this device. */
export function ThemeToggle({ className }: { className?: string }) {
  const theme = useTheme();
  const [english, setEnglish] = useState(false);
  useEffect(() => setEnglish(document.documentElement.lang === 'en'), []);

  function flip() {
    const next: Theme = current() === 'light' ? 'dark' : 'light';
    if (next === 'light') document.documentElement.dataset.theme = 'light';
    else delete document.documentElement.dataset.theme;
    try {
      localStorage.setItem(KEY, next);
    } catch {
      // Private mode: the switch still works for this visit.
    }
    window.dispatchEvent(new Event(EVENT));
  }

  const label = theme === 'light' ? (english ? 'Dark theme' : 'الوضع الداكن') : english ? 'Light theme' : 'الوضع الفاتح';
  return (
    <button
      type="button"
      onClick={flip}
      aria-label={label}
      title={label}
      className={cn('shrink-0 rounded-[10px] p-2 text-mist transition-colors hover:bg-tint/[0.06] hover:text-ink', className)}
    >
      {theme === 'light' ? <Moon className="h-4 w-4" aria-hidden /> : <Sun className="h-4 w-4" aria-hidden />}
    </button>
  );
}

/** Toasts that follow the page's theme. */
export function ThemedToaster(props: Omit<ComponentProps<typeof Toaster>, 'theme'>) {
  return <Toaster {...props} theme={useTheme()} />;
}
