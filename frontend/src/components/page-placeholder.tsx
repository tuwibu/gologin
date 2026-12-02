import { useTranslation } from 'react-i18next';

/** Temporary body for routes whose page lands in a later phase. */
export function PagePlaceholder({ titleKey }: { titleKey: string }) {
  const { t } = useTranslation();
  return (
    <div style={{ padding: 16 }}>
      <h1 style={{ fontSize: 16, fontWeight: 600 }}>{t(titleKey)}</h1>
      <p style={{ color: 'var(--fk-muted)' }}>{t('common.comingSoon')}</p>
    </div>
  );
}
