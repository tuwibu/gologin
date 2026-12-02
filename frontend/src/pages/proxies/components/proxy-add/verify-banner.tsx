import { useTranslation } from 'react-i18next';
import { Alert } from '@tuwibu/fluentkit-react';
import { MAX_PROXY_LINES, type VerifyProxyResult } from '../../utils/bulk-proxy-parser';

/** Live summary of the pasted list: how many lines parse, are malformed or repeat. */
export function VerifyBanner({ result }: { result: VerifyProxyResult | null }) {
  const { t } = useTranslation();
  if (!result) return null;

  const overLimit = result.total > MAX_PROXY_LINES;
  const tone = overLimit || result.valid === 0 ? 'destructive' : result.malformed.length || result.duplicates.length ? 'warning' : 'success';

  return (
    <Alert tone={tone}>
      <div className="flex flex-wrap gap-1.5 items-center">
        <span>
          <strong>{result.valid}</strong> {t('proxies.verify.valid', { total: result.total })}
        </span>
        {result.malformed.length > 0 && <span>· {t('proxies.verify.malformed', { count: result.malformed.length })}</span>}
        {result.duplicates.length > 0 && <span>· {t('proxies.verify.duplicates', { count: result.duplicates.length })}</span>}
        {overLimit && <span style={{ fontWeight: 600 }}>· {t('proxies.verify.tooMany', { max: MAX_PROXY_LINES })}</span>}
      </div>
    </Alert>
  );
}
