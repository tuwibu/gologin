import { useTranslation } from 'react-i18next';
import { ConfirmDialog } from '@tuwibu/fluentkit-react';
import { useProfileMutations } from '../hooks/use-profiles';

/** What a confirm dialog acts on: the ids plus a name to show when there is exactly one. */
export interface ConfirmTarget {
  ids: number[];
  /** Name of the profile when ids.length === 1. */
  name?: string;
}

interface DialogProps {
  target: ConfirmTarget | null;
  onClose: (done: boolean) => void;
}

const describe = (target: ConfirmTarget) => ({ count: target.ids.length, name: target.name ?? '' });

/** Move profiles to the trash (reversible). */
export function TrashProfilesDialog({ target, onClose }: DialogProps) {
  const { t } = useTranslation();
  const { trash } = useProfileMutations();
  return (
    <ConfirmDialog
      open={target != null}
      onOpenChange={(o) => !o && onClose(false)}
      title={t('profiles.trash.confirmTitle')}
      description={target ? t(target.ids.length === 1 ? 'profiles.trash.confirmBodyOne' : 'profiles.trash.confirmBodyMany', describe(target)) : undefined}
      confirmText={t('profiles.trash.confirm')}
      danger
      loading={trash.isPending}
      onConfirm={() => {
        if (!target) return;
        trash.mutate(target.ids, { onSuccess: () => onClose(true) });
      }}
    />
  );
}

/** Bring trashed profiles back. */
export function RestoreProfilesDialog({ target, onClose }: DialogProps) {
  const { t } = useTranslation();
  const { restore } = useProfileMutations();
  return (
    <ConfirmDialog
      open={target != null}
      onOpenChange={(o) => !o && onClose(false)}
      title={t('profiles.restore.confirmTitle')}
      description={target ? t('profiles.restore.confirmBody', describe(target)) : undefined}
      confirmText={t('profiles.restore.confirm')}
      loading={restore.isPending}
      onConfirm={() => {
        if (!target) return;
        restore.mutate(target.ids, { onSuccess: () => onClose(true) });
      }}
    />
  );
}

/** Permanent delete: removes rows and profile folders; cannot be undone. */
export function HardDeleteProfilesDialog({ target, onClose }: DialogProps) {
  const { t } = useTranslation();
  const { deletePermanently } = useProfileMutations();
  return (
    <ConfirmDialog
      open={target != null}
      onOpenChange={(o) => !o && onClose(false)}
      title={t('profiles.hardDelete.confirmTitle')}
      description={target ? t('profiles.hardDelete.confirmBody', describe(target)) : undefined}
      confirmText={t('profiles.hardDelete.confirm')}
      danger
      loading={deletePermanently.isPending}
      onConfirm={() => {
        if (!target) return;
        deletePermanently.mutate(target.ids, { onSuccess: () => onClose(true) });
      }}
    />
  );
}

/** Regenerate fingerprint: the profile gets a brand-new identity; its browser data stays. */
export function RegenerateFingerprintDialog({ target, onClose }: { target: { id: number; name: string } | null; onClose: () => void }) {
  const { t } = useTranslation();
  const { regenerate } = useProfileMutations();
  return (
    <ConfirmDialog
      open={target != null}
      onOpenChange={(o) => !o && onClose()}
      title={t('profiles.regenerate.confirmTitle')}
      description={target ? t('profiles.regenerate.confirmBody', { name: target.name }) : undefined}
      confirmText={t('profiles.regenerate.confirm')}
      danger
      loading={regenerate.isPending}
      onConfirm={() => {
        if (!target) return;
        regenerate.mutate(target.id, { onSuccess: onClose });
      }}
    />
  );
}
