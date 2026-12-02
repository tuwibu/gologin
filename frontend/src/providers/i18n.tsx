import { useEffect, type PropsWithChildren } from 'react';
import i18n from 'i18next';
import { I18nextProvider, initReactI18next } from 'react-i18next';
import { useSettings } from '@/hooks/use-settings';
import vi from '@/locales/vi.json';
import en from '@/locales/en.json';

void i18n.use(initReactI18next).init({
  resources: { vi: { translation: vi }, en: { translation: en } },
  lng: 'vi',
  fallbackLng: 'en',
  interpolation: { escapeValue: false },
  returnNull: false,
});

/** Follows the language saved in Go settings (default vi); i18next starts on vi until it loads. */
export function I18nProvider({ children }: PropsWithChildren) {
  const { data } = useSettings();
  const language = data?.language;

  useEffect(() => {
    if (language && i18n.language !== language) void i18n.changeLanguage(language);
  }, [language]);

  return <I18nextProvider i18n={i18n}>{children}</I18nextProvider>;
}
