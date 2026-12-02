import { useEffect, type ReactNode } from 'react';
import { PersistedConfigProvider, useTheme as useFkTheme } from '@tuwibu/fluentkit-react';
import { useSettings } from '@/hooks/use-settings';

// Single theme source for the app: fk PersistedConfigProvider (non-scoped singleton).
// fk drives light/dark via [data-theme] on <html> and persists the mode under
// `fk-theme-mode` — the same key and default the pre-paint script in index.html reads.

export function ThemeProvider({ children }: { children: ReactNode }) {
  return (
    <PersistedConfigProvider defaultMode="dark" token={{ fontSize: 13, borderRadius: 8 }}>
      {children}
    </PersistedConfigProvider>
  );
}

// Contract: components read theme state/setters ONLY from here, never from fk directly.
export const useTheme = useFkTheme;

/** Applies the theme saved in Go settings once they load ('system' follows the OS). Renders nothing. */
export function ThemeSync() {
  const { data } = useSettings();
  const { setMode } = useTheme();
  const theme = data?.theme;
  useEffect(() => {
    if (!theme) return;
    if (theme === 'light' || theme === 'dark') setMode(theme);
    else setMode(window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark');
    // setMode identity is not guaranteed stable; only a settings change should re-apply.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [theme]);
  return null;
}
