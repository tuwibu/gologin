import { useCallback, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from '@tuwibu/fluentkit-react';
import { api, errorMessage } from '@/lib/api';
import { useWailsEvent } from '@/hooks/use-wails-event';
import { WAILS_EVENTS, type BulkOpenProgressEvent } from '@/types/wails-events';

export interface BulkLaunchParams {
  concurrency: number;
  delayMs: number;
  /** Temporary proxies, assigned round-robin; empty = keep each profile's own proxy. */
  proxyList: string[];
}

export type BulkLaunchPhase = 'idle' | 'running' | 'finished' | 'cancelled';

/** Drives one bulk launch: start, live progress from profile:bulk-open-progress, cancel. */
export function useBulkLaunch(ids: number[]) {
  const { t } = useTranslation();
  const [phase, setPhase] = useState<BulkLaunchPhase>('idle');
  const [progress, setProgress] = useState<BulkOpenProgressEvent | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Events only count while a run started from this hook is in flight.
  const activeRef = useRef(false);

  useWailsEvent<BulkOpenProgressEvent>(WAILS_EVENTS.PROFILE_BULK_OPEN_PROGRESS, (p) => {
    if (!activeRef.current) return;
    setProgress(p);
    if (p.total > 0 && p.done >= p.total) {
      activeRef.current = false;
      setPhase('finished');
      const msg = t('profiles.bulkOpen.result', { ok: p.done - p.failed, failed: p.failed });
      if (p.failed > 0) toast.warning(msg);
      else toast.success(msg);
    }
  });

  const start = useCallback(
    async (params: BulkLaunchParams) => {
      setError(null);
      setProgress({ done: 0, total: ids.length, failed: 0 });
      activeRef.current = true;
      setPhase('running');
      try {
        await api.OpenProfilesBulk(ids, params);
      } catch (err) {
        activeRef.current = false;
        setPhase('idle');
        setProgress(null);
        setError(errorMessage(err, t('profiles.bulkOpen.startFailed')));
      }
    },
    [ids, t],
  );

  const cancel = useCallback(async () => {
    activeRef.current = false;
    setPhase('cancelled');
    try {
      await api.CancelBulkOpen();
    } catch (err) {
      toast.error(errorMessage(err, t('profiles.bulkOpen.cancelFailed')));
    }
  }, [t]);

  const reset = useCallback(() => {
    activeRef.current = false;
    setPhase('idle');
    setProgress(null);
    setError(null);
  }, []);

  return { phase, progress, error, start, cancel, reset };
}
