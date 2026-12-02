import { useTranslation } from 'react-i18next';
import { ConfirmDialog } from '@tuwibu/fluentkit-react';
import { useGroupMutations, type Group } from '../hooks/use-groups';

interface GroupDeleteDialogProps {
  /** Group to delete; null closes the dialog. */
  group: Group | null;
  onClose: () => void;
}

/** Delete a group. Its profiles are NOT deleted; they just lose the group. */
export function GroupDeleteDialog({ group, onClose }: GroupDeleteDialogProps) {
  const { t } = useTranslation();
  const { remove } = useGroupMutations();
  return (
    <ConfirmDialog
      open={group != null}
      onOpenChange={(o) => !o && onClose()}
      title={t('groups.delete.title')}
      description={group ? t('groups.delete.body', { name: group.name, count: group.profileCount }) : undefined}
      confirmText={t('groups.delete.confirm')}
      danger
      loading={remove.isPending}
      onConfirm={() => {
        if (!group) return;
        remove.mutate(group.id, { onSuccess: onClose });
      }}
    />
  );
}
