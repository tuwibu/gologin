import { useTranslation } from 'react-i18next';
import { Alert, Button, PageHead, toast } from '@tuwibu/fluentkit-react';
import { api, errorMessage } from '@/lib/api';
import { useAppVersion } from '@/hooks/use-app-version';
import { useSettings } from '@/hooks/use-settings';
import { useDataDir } from '@/pages/browsers/hooks/use-browsers';
import { SettingsForm } from '@/pages/settings/settings-form';

export function SettingsPage() {
  const { t } = useTranslation();
  const { data: settings, isError, error } = useSettings();
  const { data: dataDir } = useDataDir();
  const version = useAppVersion();

  const openFolder = () => api.OpenDataFolder().catch((err) => toast.error(errorMessage(err, t('common.error'))));

  return (
    <>
      <PageHead title={t('nav.settings')} />
      <div className="flex flex-col gap-6" style={{ maxWidth: 720 }}>
        {isError && <Alert tone="destructive">{errorMessage(error, t('settings.loadFailed'))}</Alert>}
        {settings && <SettingsForm settings={settings} />}

        <section aria-labelledby="settings-data-title" className="flex flex-col gap-2">
          <h2 id="settings-data-title" style={{ fontSize: 14, fontWeight: 600 }}>
            {t('settings.data.title')}
          </h2>
          {dataDir && (
            <p className="break-all" style={{ fontSize: 12, color: 'var(--fk-muted)' }}>
              {dataDir}
            </p>
          )}
          <div>
            <Button variant="default" icon="folder" onClick={() => void openFolder()}>
              {t('settings.data.open')}
            </Button>
          </div>
        </section>

        {version && (
          <p style={{ fontSize: 12, color: 'var(--fk-muted)' }}>{t('settings.version', { version })}</p>
        )}
      </div>
    </>
  );
}
