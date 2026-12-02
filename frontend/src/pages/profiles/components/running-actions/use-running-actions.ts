import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from '@tuwibu/fluentkit-react';
import { api, errorMessage } from '@/lib/api';
import { Status, type ArrangeOptions } from '../../../../../bindings/gologin/pkg/profile/models.js';
import { useProfileStatusMap } from '../../hooks/profile-status-context';

/** Close all asks for confirmation from this many running profiles up. */
const CLOSE_CONFIRM_THRESHOLD = 5;

/** Running count + Arrange / Close all actions for the Profiles page. */
export function useRunningActions() {
  const { t } = useTranslation();
  const statuses = useProfileStatusMap();
  let runningCount = 0;
  for (const rt of statuses.values()) if (rt.status === Status.StatusRunning) runningCount++;

  const [busy, setBusy] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);

  const closeAll = useCallback(async () => {
    setBusy(true);
    try {
      await api.CloseAllProfiles();
      toast.success(t('profiles.running.toast.allClosed'));
    } catch (err) {
      toast.error(errorMessage(err, t('profiles.running.toast.closeFailed')));
    } finally {
      setBusy(false);
      setConfirmOpen(false);
    }
  }, [t]);

  const requestCloseAll = useCallback(() => {
    if (runningCount >= CLOSE_CONFIRM_THRESHOLD) setConfirmOpen(true);
    else void closeAll();
  }, [runningCount, closeAll]);

  const arrange = useCallback(
    async (opts: ArrangeOptions) => {
      setBusy(true);
      try {
        await api.ArrangeProfiles(opts);
        toast.success(t('profiles.running.toast.arranged'));
      } catch (err) {
        toast.error(errorMessage(err, t('profiles.running.toast.arrangeFailed')));
      } finally {
        setBusy(false);
      }
    },
    [t],
  );

  return { runningCount, busy, confirmOpen, setConfirmOpen, closeAll, requestCloseAll, arrange };
}
