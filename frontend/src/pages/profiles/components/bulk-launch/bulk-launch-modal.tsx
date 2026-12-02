import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, Field, Input, Modal, ModalActions, Progress, Textarea } from '@tuwibu/fluentkit-react';
import { useSettings } from '@/hooks/use-settings';
import { parseProxyList } from './parse-proxy-list';
import { useBulkLaunch } from './use-bulk-launch';

// Limits mirror validateSettings (concurrency) and maxBulkDelay (delay) on the Go side.
const MIN_CONCURRENCY = 1;
const MAX_CONCURRENCY = 10;
const MAX_DELAY_MS = 60_000;
const DEFAULT_CONCURRENCY = 3;

interface BulkLaunchModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  ids: number[];
  /** Called when the modal is dismissed after a run started (selection can be cleared). */
  onDone?: () => void;
}

/** Launch the selected profiles with limited concurrency, an optional delay and a temporary proxy list. */
export function BulkLaunchModal({ open, onOpenChange, ids, onDone }: BulkLaunchModalProps) {
  const { t } = useTranslation();
  const { data: settings } = useSettings();
  const { phase, progress, error, start, cancel, reset } = useBulkLaunch(ids);
  const [concurrency, setConcurrency] = useState(String(DEFAULT_CONCURRENCY));
  const [delayMs, setDelayMs] = useState('0');
  const [rawList, setRawList] = useState('');

  useEffect(() => {
    if (!open) return;
    reset();
    setConcurrency(String(settings?.maxBulkConcurrency ?? DEFAULT_CONCURRENCY));
    setDelayMs('0');
    setRawList('');
    // Re-seed only when the dialog opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const parsed = useMemo(() => parseProxyList(rawList), [rawList]);
  const concurrencyNum = Number(concurrency);
  const delayNum = Number(delayMs);
  const concurrencyOk = Number.isInteger(concurrencyNum) && concurrencyNum >= MIN_CONCURRENCY && concurrencyNum <= MAX_CONCURRENCY;
  const delayOk = Number.isInteger(delayNum) && delayNum >= 0 && delayNum <= MAX_DELAY_MS;
  const listOk = parsed.invalid.length === 0;
  const canStart = ids.length > 0 && concurrencyOk && delayOk && listOk;

  const running = phase === 'running';
  const started = phase !== 'idle';
  const pct = progress && progress.total > 0 ? (progress.done / progress.total) * 100 : 0;

  const close = () => {
    if (running) void cancel();
    if (started) onDone?.();
    onOpenChange(false);
  };

  return (
    <Modal
      open={open}
      onOpenChange={(o) => (o ? onOpenChange(true) : close())}
      size="md"
      title={t('profiles.bulkOpen.title')}
      footer={
        started ? (
          <ModalActions
            cancel={
              running
                ? { label: t('profiles.bulkOpen.cancelRun'), onClick: () => void cancel() }
                : { label: t('common.close'), onClick: close }
            }
          />
        ) : (
          <ModalActions
            cancel={{ label: t('common.cancel'), onClick: close }}
            submit={{
              label: t('profiles.bulkOpen.start', { count: ids.length }),
              disabled: !canStart,
              onClick: () =>
                void start({ concurrency: concurrencyNum, delayMs: delayNum, proxyList: parsed.valid }),
            }}
          />
        )
      }
    >
      <div className="flex flex-col gap-3">
        {!started && (
          <>
            <p style={{ margin: 0, fontSize: 13, color: 'var(--fk-muted)' }}>
              {t('profiles.bulkOpen.desc', { count: ids.length })}
            </p>
            <div className="flex gap-3">
              <div className="flex-1">
                <Field
                  htmlFor="bulk-open-concurrency"
                  label={t('profiles.bulkOpen.concurrency')}
                  hint={t('profiles.bulkOpen.concurrencyHint', { min: MIN_CONCURRENCY, max: MAX_CONCURRENCY })}
                  error={concurrencyOk ? undefined : t('profiles.bulkOpen.concurrencyInvalid', { min: MIN_CONCURRENCY, max: MAX_CONCURRENCY })}
                >
                  <Input
                    id="bulk-open-concurrency"
                    block
                    type="number"
                    min={MIN_CONCURRENCY}
                    max={MAX_CONCURRENCY}
                    value={concurrency}
                    invalid={!concurrencyOk}
                    onChange={(e) => setConcurrency(e.target.value)}
                  />
                </Field>
              </div>
              <div className="flex-1">
                <Field
                  htmlFor="bulk-open-delay"
                  label={t('profiles.bulkOpen.delay')}
                  hint={t('profiles.bulkOpen.delayHint')}
                  error={delayOk ? undefined : t('profiles.bulkOpen.delayInvalid', { max: MAX_DELAY_MS })}
                >
                  <Input
                    id="bulk-open-delay"
                    block
                    type="number"
                    min={0}
                    max={MAX_DELAY_MS}
                    step={100}
                    value={delayMs}
                    invalid={!delayOk}
                    onChange={(e) => setDelayMs(e.target.value)}
                  />
                </Field>
              </div>
            </div>
            <Field
              htmlFor="bulk-open-proxies"
              label={t('profiles.bulkOpen.proxies')}
              hint={t('profiles.bulkOpen.proxiesHint')}
              error={
                listOk
                  ? undefined
                  : t('profiles.bulkOpen.proxiesInvalid', {
                      count: parsed.invalid.length,
                      lines: parsed.invalid.slice(0, 5).map((p) => p.line).join(', '),
                    })
              }
            >
              <Textarea
                id="bulk-open-proxies"
                rows={6}
                value={rawList}
                onChange={(e) => setRawList(e.target.value)}
                placeholder={'host:port\nuser:pass@host:port\nsocks5://host:port:user:pass'}
                spellCheck={false}
              />
            </Field>
            {parsed.valid.length > 0 && (
              <span style={{ fontSize: 12, color: 'var(--fk-muted)' }}>
                {t('profiles.bulkOpen.proxiesCount', { count: parsed.valid.length })}
              </span>
            )}
            {error && <Alert tone="destructive">{error}</Alert>}
          </>
        )}

        {started && progress && (
          <div className="flex flex-col gap-2" aria-live="polite">
            <Progress value={pct} showLabel />
            <span style={{ fontSize: 13 }}>
              {t('profiles.bulkOpen.progress', { done: progress.done, total: progress.total, failed: progress.failed })}
            </span>
            {phase === 'cancelled' && <Alert tone="warning">{t('profiles.bulkOpen.cancelled')}</Alert>}
            {phase === 'finished' && (
              <Alert tone={progress.failed > 0 ? 'warning' : 'success'}>
                {t('profiles.bulkOpen.result', { ok: progress.done - progress.failed, failed: progress.failed })}
              </Alert>
            )}
          </div>
        )}
      </div>
    </Modal>
  );
}
