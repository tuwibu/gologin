import { useCallback, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { BulkBarActions, Button } from '@tuwibu/fluentkit-react';
import { DataTable } from '@/components/table';
import { queryKeys } from '@/lib/query-keys';
import { makeProfilePageFetcher, type Profile } from '../../hooks/use-profiles';
import { HardDeleteProfilesDialog, RestoreProfilesDialog, type ConfirmTarget } from '../profile-delete-dialogs';
import { buildTrashColumns } from './columns';

const fetchTrashed = makeProfilePageFetcher({ groupId: 0, tag: '', trashed: true });

/** Trashed profiles: restore or delete permanently, one at a time or in bulk. */
export function ProfileTrashTable({ onTotalChange }: { onTotalChange?: (total: number) => void }) {
  const { t } = useTranslation();
  const [restoring, setRestoring] = useState<ConfirmTarget | null>(null);
  const [deleting, setDeleting] = useState<ConfirmTarget | null>(null);
  const [pendingClear, setPendingClear] = useState<(() => void) | null>(null);

  const onRestore = useCallback((p: Profile) => setRestoring({ ids: [p.id], name: p.name }), []);
  const onDelete = useCallback((p: Profile) => setDeleting({ ids: [p.id], name: p.name }), []);

  const columns = useMemo(
    () => [
      ...buildTrashColumns(t),
      {
        key: 'actions',
        title: t('profiles.col.actions'),
        width: 120,
        fixed: 'right' as const,
        resizable: false,
        render: (_v: unknown, p: Profile) => (
          <div className="flex items-center gap-1">
            <Button variant="ghost" size="sm" iconOnly icon="rotate-ccw" title={t('profiles.restore.action')} aria-label={t('profiles.restore.action')} onClick={() => onRestore(p)} />
            <Button variant="ghost" size="sm" iconOnly danger icon="trash" title={t('profiles.hardDelete.action')} aria-label={t('profiles.hardDelete.action')} onClick={() => onDelete(p)} />
          </div>
        ),
      },
    ],
    [t, onRestore, onDelete],
  );

  return (
    <>
      <DataTable<Profile>
        tableId="profiles-trash"
        queryKey={queryKeys.profilesTableTrash}
        fetchPage={fetchTrashed}
        columns={columns}
        searchPlaceholder={t('profiles.searchPlaceholder')}
        onTotalChange={onTotalChange}
        bulkActions={(ids, clear) => (
          <BulkBarActions
            items={[
              {
                key: 'restore',
                label: t('profiles.restore.action'),
                icon: 'rotate-ccw',
                primary: true,
                onClick: () => {
                  setPendingClear(() => clear);
                  setRestoring({ ids });
                },
              },
              {
                key: 'delete',
                label: t('profiles.hardDelete.action'),
                icon: 'trash',
                danger: true,
                separatorBefore: true,
                onClick: () => {
                  setPendingClear(() => clear);
                  setDeleting({ ids });
                },
              },
            ]}
          />
        )}
      />
      <RestoreProfilesDialog
        target={restoring}
        onClose={(done) => {
          if (done) pendingClear?.();
          setRestoring(null);
        }}
      />
      <HardDeleteProfilesDialog
        target={deleting}
        onClose={(done) => {
          if (done) pendingClear?.();
          setDeleting(null);
        }}
      />
    </>
  );
}
