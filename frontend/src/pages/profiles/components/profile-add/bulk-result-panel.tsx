import { useTranslation } from 'react-i18next';
import { Alert, Button } from '@tuwibu/fluentkit-react';

export interface BulkFailureRow {
  /** What the user recognises: generated name or the pasted line. */
  label: string;
  error: string;
}

interface BulkResultPanelProps {
  created: number;
  failed: BulkFailureRow[];
  onAgain: () => void;
  onClose: () => void;
}

/** Outcome of a bulk create / import: created count plus a table of the items that failed. */
export function BulkResultPanel({ created, failed, onAgain, onClose }: BulkResultPanelProps) {
  const { t } = useTranslation();
  return (
    <div className="flex flex-col gap-3">
      <Alert tone={failed.length === 0 ? 'success' : created > 0 ? 'warning' : 'destructive'}>
        {t('profiles.bulk.result', { created, failed: failed.length })}
      </Alert>
      {failed.length > 0 && (
        <div className="overflow-auto rounded border border-[var(--fk-card-border)]" style={{ maxHeight: 240 }}>
          <table className="w-full text-left" style={{ fontSize: 12 }}>
            <thead>
              <tr style={{ color: 'var(--fk-muted)' }}>
                <th className="px-2 py-1">{t('profiles.bulk.failedItem')}</th>
                <th className="px-2 py-1">{t('profiles.bulk.failedReason')}</th>
              </tr>
            </thead>
            <tbody>
              {failed.map((f, i) => (
                <tr key={i} className="border-t border-[var(--fk-card-border)]">
                  <td className="px-2 py-1 whitespace-nowrap">{f.label}</td>
                  <td className="px-2 py-1">{f.error}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <div className="flex justify-end gap-2">
        <Button variant="default" onClick={onAgain}>
          {t('profiles.bulk.again')}
        </Button>
        <Button variant="primary" onClick={onClose}>
          {t('common.close')}
        </Button>
      </div>
    </div>
  );
}
