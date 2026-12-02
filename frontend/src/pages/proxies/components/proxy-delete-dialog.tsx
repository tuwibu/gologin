import { useTranslation } from 'react-i18next';
import { ConfirmDialog } from '@tuwibu/fluentkit-react';
import { useProxyMutations } from '../hooks/use-proxies';

/** What the dialog deletes: the ids plus the address to show when there is exactly one. */
export interface ProxyDeleteTarget {
  ids: number[];
  address?: string;
}

interface ProxyDeleteDialogProps {
  target: ProxyDeleteTarget | null;
  onClose: (done: boolean) => void;
}

/** Delete proxies. Profiles that used them are kept and fall back to a direct connection. */
export function ProxyDeleteDialog({ target, onClose }: ProxyDeleteDialogProps) {
  const { t } = useTranslation();
  const { remove } = useProxyMutations();
  return (
    <ConfirmDialog
      open={target != null}
      onOpenChange={(o) => !o && onClose(false)}
      title={t('proxies.delete.title')}
      description={target ? t(target.ids.length === 1 ? 'proxies.delete.bodyOne' : 'proxies.delete.bodyMany', { count: target.ids.length, address: target.address ?? '' }) : undefined}
      confirmText={t('proxies.delete.confirm')}
      danger
      loading={remove.isPending}
      onConfirm={() => {
        if (!target) return;
        remove.mutate(target.ids, { onSuccess: () => onClose(true) });
      }}
    />
  );
}
