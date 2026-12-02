import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, Button, PageHead, toast } from '@tuwibu/fluentkit-react';
import { api, errorMessage } from '@/lib/api';
import { BrowserTable } from '@/pages/browsers/components/browser-table';
import { useDataDir } from '@/pages/browsers/hooks/use-browsers';
import { useBrowserVersions } from '@/pages/profiles/hooks/use-profiles';

export function BrowsersPage() {
  const { t } = useTranslation();
  const [total, setTotal] = useState(0);
  const { data: dataDir } = useDataDir();
  const { data: versions } = useBrowserVersions();
  // Go falls back to the installed builds only when the version list could not be fetched.
  const offline = versions?.some((v) => v.offline) ?? false;

  const openFolder = () => api.OpenDataFolder().catch((err) => toast.error(errorMessage(err, t('common.error'))));

  return (
    <>
      <PageHead
        title={t('nav.browsers')}
        summary={t('browsers.summary', { count: total })}
        actions={
          <Button variant="default" icon="folder" onClick={() => void openFolder()}>
            {t('browsers.openFolder')}
          </Button>
        }
      />
      {offline && (
        <div className="mb-3">
          <Alert tone="warning">{t('browsers.offline')}</Alert>
        </div>
      )}
      {dataDir && (
        <p className="mb-3 truncate" style={{ fontSize: 12, color: 'var(--fk-muted)' }} title={dataDir}>
          {t('browsers.folder', { path: dataDir })}
        </p>
      )}
      <BrowserTable onTotalChange={setTotal} />
    </>
  );
}
