import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTheme } from '@/providers/theme';
import { api } from '@/lib/api';
import { queryKeys } from '@/lib/query-keys';
import type { Settings } from '../../bindings/gologin/models.js';

export type Language = 'vi' | 'en';
export type ThemeMode = 'dark' | 'light';

export function useSettings() {
  return useQuery({ queryKey: queryKeys.settings, queryFn: () => api.GetSettings(), staleTime: Infinity });
}

export function useSaveSettings() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (s: Settings) => api.SaveSettings(s),
    onSuccess: (_d, s) => qc.setQueryData(queryKeys.settings, s),
  });
}

/** Switch UI language/theme: applied immediately (sync components), persisted to Go settings. */
export function usePreferences() {
  const { data: settings } = useSettings();
  const save = useSaveSettings();
  const { setMode } = useTheme();
  return {
    settings,
    setLanguage: (language: Language) => {
      if (settings) save.mutate({ ...settings, language });
    },
    setTheme: (theme: ThemeMode) => {
      setMode(theme);
      if (settings) save.mutate({ ...settings, theme });
    },
  };
}
