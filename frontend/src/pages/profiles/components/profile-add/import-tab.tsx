import { useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, Badge, Button, Field, Progress, Textarea } from '@tuwibu/fluentkit-react';
import { errorMessage } from '@/lib/api';
import { parseProxyDisplay } from '@/components/table';
import { useBulkProgress, useProfileMutations } from '../../hooks/use-profiles';
import { parseImportLines } from '../../schemas';
import { BulkResultPanel, type BulkFailureRow } from './bulk-result-panel';

/** Preview rows rendered at most; the whole text is still validated and imported. */
const PREVIEW_LIMIT = 200;

interface Result {
  created: number;
  failed: BulkFailureRow[];
}

/** Import profiles from `name|proxy` lines (pasted or loaded from a .txt/.csv) with a verified preview. */
export function ImportTab({ onDone }: { onDone: () => void }) {
  const { t } = useTranslation();
  const { importLines } = useProfileMutations();
  const progress = useBulkProgress(importLines.isPending);
  const fileRef = useRef<HTMLInputElement>(null);
  const [text, setText] = useState('');
  const [result, setResult] = useState<Result | null>(null);
  const [error, setError] = useState<string | null>(null);

  const lines = useMemo(() => parseImportLines(text), [text]);
  const valid = useMemo(() => lines.filter((l) => !l.problem), [lines]);
  const invalidCount = lines.length - valid.length;

  const loadFile = async (file: File | undefined) => {
    if (!file) return;
    try {
      setText(await file.text());
      setError(null);
    } catch (err) {
      setError(errorMessage(err, t('profiles.import.readFailed')));
    }
  };

  const submit = async () => {
    setError(null);
    try {
      const res = await importLines.mutateAsync(valid.map((l) => l.raw));
      setResult({
        created: res.created,
        failed: (res.failed ?? []).map((f) => ({ label: valid[f.index]?.name ?? String(f.index + 1), error: f.error })),
      });
    } catch (err) {
      setError(errorMessage(err, t('profiles.toast.importFailed')));
    }
  };

  if (result) {
    return (
      <BulkResultPanel
        created={result.created}
        failed={result.failed}
        onAgain={() => {
          setResult(null);
          setText('');
        }}
        onClose={onDone}
      />
    );
  }

  const pct = progress && progress.total > 0 ? (progress.done / progress.total) * 100 : 0;

  return (
    <div className="flex flex-col gap-3">
      <Field label={t('profiles.import.label')} hint={t('profiles.import.hint')}>
        <Textarea
          rows={6}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={'Profile 1|host:port:user:pass\nProfile 2|socks5://user:pass@host:port\nProfile 3'}
          aria-label={t('profiles.import.label')}
        />
      </Field>
      <div>
        <input
          ref={fileRef}
          type="file"
          accept=".txt,.csv,text/plain"
          hidden
          onChange={(e) => {
            void loadFile(e.target.files?.[0]);
            e.target.value = '';
          }}
        />
        <Button type="button" variant="outline" icon="import" onClick={() => fileRef.current?.click()}>
          {t('profiles.import.loadFile')}
        </Button>
      </div>

      {lines.length > 0 && (
        <>
          <div className="flex items-center gap-2">
            <Badge tone="success">{t('profiles.import.validCount', { count: valid.length })}</Badge>
            {invalidCount > 0 && <Badge tone="destructive">{t('profiles.import.invalidCount', { count: invalidCount })}</Badge>}
          </div>
          <div className="overflow-auto rounded border border-[var(--fk-card-border)]" style={{ maxHeight: 200 }}>
            <table className="w-full text-left" style={{ fontSize: 12 }}>
              <thead>
                <tr style={{ color: 'var(--fk-muted)' }}>
                  <th className="px-2 py-1">#</th>
                  <th className="px-2 py-1">{t('profiles.field.name')}</th>
                  <th className="px-2 py-1">{t('profiles.field.proxy')}</th>
                  <th className="px-2 py-1">{t('profiles.import.check')}</th>
                </tr>
              </thead>
              <tbody>
                {lines.slice(0, PREVIEW_LIMIT).map((l) => {
                  const px = l.proxy && !l.problem ? parseProxyDisplay(l.proxy) : null;
                  return (
                    <tr key={l.index} className="border-t border-[var(--fk-card-border)]">
                      <td className="px-2 py-1">{l.index + 1}</td>
                      <td className="px-2 py-1">{l.name || '-'}</td>
                      <td className="px-2 py-1">{px ? `${px.scheme}://${px.address}` : l.proxy ? l.proxy.slice(0, 40) : t('profiles.proxy.direct')}</td>
                      <td className="px-2 py-1" style={{ color: l.problem ? 'var(--fk-destructive)' : 'var(--fk-success)' }}>
                        {l.problem ? t(l.problem) : t('profiles.import.ok')}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {lines.length > PREVIEW_LIMIT && (
            <span style={{ fontSize: 12, color: 'var(--fk-muted)' }}>
              {t('profiles.import.previewTruncated', { shown: PREVIEW_LIMIT, total: lines.length })}
            </span>
          )}
        </>
      )}

      {error && <Alert tone="destructive">{error}</Alert>}
      {importLines.isPending && (
        <div className="flex flex-col gap-1" aria-live="polite">
          <Progress value={pct} showLabel />
          {progress && (
            <span style={{ fontSize: 12, color: 'var(--fk-muted)' }}>
              {t('profiles.bulk.progress', { done: progress.done, total: progress.total })}
            </span>
          )}
        </div>
      )}
      <div className="flex justify-end">
        <Button variant="primary" loading={importLines.isPending} disabled={valid.length === 0} onClick={() => void submit()}>
          {importLines.isPending ? t('profiles.importing') : t('profiles.import.submit', { count: valid.length })}
        </Button>
      </div>
    </div>
  );
}
