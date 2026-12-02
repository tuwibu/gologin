import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { zodResolver } from '@hookform/resolvers/zod';
import { Alert, Button, Form, type Option } from '@tuwibu/fluentkit-react';
import { FormProvider, FormSelect, FormTextarea, useForm, useWatch } from '@/components/form';
import { useDebounceValue } from '@/hooks/use-debounce-value';
import { errorMessage } from '@/lib/api';
import { useProxyMutations } from '../../hooks/use-proxies';
import { BULK_PROXY_DEFAULTS, bulkProxyFormSchema, type BulkProxyFormValues } from '../../schemas';
import {
  BULK_PROXY_FORMATS,
  MAX_PROXY_LINES,
  autoDetectFormat,
  verifyBulkProxies,
  type ParsedProxyData,
} from '../../utils/bulk-proxy-parser';
import { SchemeField } from '../proxy-fields';
import { VerifyBanner } from './verify-banner';

interface Result {
  inserted: number;
  dup: number;
  invalid: number;
}

const FORMAT_OPTIONS: Option[] = BULK_PROXY_FORMATS.map((f) => ({ value: f.value, label: f.label }));

/** One line in a format Go's ProxyParser accepts, with the chosen scheme prefix. */
function toImportLine(d: ParsedProxyData, scheme: string): string {
  const cred = d.username ? `${d.username}:${d.password ?? ''}@` : '';
  return `${scheme}://${cred}${d.address}`;
}

/** Import many proxies from pasted text: parsed and previewed here, saved by Go's ImportProxies. */
export function BulkTab({ onDone }: { onDone: () => void }) {
  const { t } = useTranslation();
  const { importText } = useProxyMutations();
  const methods = useForm<BulkProxyFormValues>({ resolver: zodResolver(bulkProxyFormSchema), defaultValues: BULK_PROXY_DEFAULTS });
  const [result, setResult] = useState<Result | null>(null);
  const [error, setError] = useState<string | null>(null);

  const text = useWatch({ control: methods.control, name: 'text' });
  const format = useWatch({ control: methods.control, name: 'format' });
  const debouncedText = useDebounceValue(text, 300);
  const verify = useMemo(() => (debouncedText.trim() ? verifyBulkProxies(debouncedText, format) : null), [debouncedText, format]);

  const overLimit = (verify?.total ?? 0) > MAX_PROXY_LINES;
  // `verify` trails typing by the debounce; block submit until it has caught up.
  const stale = debouncedText !== text;
  const canSubmit = !!verify && verify.valid > 0 && !overLimit && !stale;

  const detectFormat = () => {
    const first = text.split(/\r?\n/).find((l) => l.trim());
    if (first) methods.setValue('format', autoDetectFormat(first));
  };

  const submit = methods.handleSubmit(async (v) => {
    if (!verify || !canSubmit) return;
    setError(null);
    const lines = verify.rows.filter((r) => r.status === 'valid' && r.data).map((r) => toImportLine(r.data!, v.scheme));
    try {
      const res = await importText.mutateAsync(lines.join('\n'));
      // Lines the preview already rejected never reach Go; count them with Go's own tallies.
      setResult({
        inserted: res.inserted,
        dup: res.dup + verify.duplicates.length,
        invalid: res.invalid + verify.malformed.length,
      });
    } catch (err) {
      setError(errorMessage(err, t('proxies.import.failed')));
    }
  });

  if (result) {
    return (
      <div className="flex flex-col gap-3">
        <Alert tone={result.inserted > 0 ? (result.invalid > 0 ? 'warning' : 'success') : 'destructive'}>
          <div className="flex flex-col gap-0.5" aria-live="polite">
            <strong>{t('proxies.import.inserted', { count: result.inserted })}</strong>
            <span>{t('proxies.import.dup', { count: result.dup })}</span>
            <span>{t('proxies.import.invalid', { count: result.invalid })}</span>
          </div>
        </Alert>
        <div className="flex justify-end gap-2">
          <Button
            variant="default"
            onClick={() => {
              setResult(null);
              methods.reset(BULK_PROXY_DEFAULTS);
            }}
          >
            {t('proxies.import.again')}
          </Button>
          <Button variant="primary" onClick={onDone}>
            {t('common.close')}
          </Button>
        </div>
      </div>
    );
  }

  return (
    <FormProvider {...methods}>
      <Form columns={2} as="div">
        <div className="flex gap-2 items-end [&>:first-child]:flex-1 [&>:first-child]:min-w-0" style={{ gridColumn: '1 / -1' }}>
          <FormSelect name="format" label={t('proxies.field.format')} options={FORMAT_OPTIONS} />
          <Button type="button" variant="outline" onClick={detectFormat}>
            {t('proxies.import.autoDetect')}
          </Button>
        </div>
        <SchemeField />
        <FormTextarea
          name="text"
          rows={10}
          label={t('proxies.import.label')}
          hint={t('proxies.import.hint', { max: MAX_PROXY_LINES })}
          placeholder={'1.2.3.4:8080\n5.6.7.8:3128:user:pass'}
          span="full"
        />
      </Form>
      <div className="mt-3 flex flex-col gap-2">
        <VerifyBanner result={verify} />
        {error && <Alert tone="destructive">{error}</Alert>}
      </div>
      <div className="flex justify-end mt-4">
        <Button variant="primary" loading={importText.isPending} disabled={!canSubmit} onClick={() => void submit()}>
          {importText.isPending ? t('proxies.import.importing') : t('proxies.import.submit', { count: verify?.valid ?? 0 })}
        </Button>
      </div>
    </FormProvider>
  );
}
