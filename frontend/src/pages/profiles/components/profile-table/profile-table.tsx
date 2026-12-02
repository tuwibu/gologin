import { useCallback, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { BulkBarActions, Select, type Option } from '@tuwibu/fluentkit-react';
import { DataTable } from '@/components/table';
import { GroupSelect } from '@/components/filters/group-select';
import { queryKeys } from '@/lib/query-keys';
import { useProfileStatusMap } from '../../hooks/profile-status-context';
import { makeProfilePageFetcher, useProfileMutations, useProfileTags, type Profile } from '../../hooks/use-profiles';
import { ProfileEditDialog } from '../profile-edit-dialog';
import { BulkLaunchModal } from '../bulk-launch/bulk-launch-modal';
import { ProfileBulkEditModal, type BulkEditTarget } from '../profile-bulk-edit-modal';
import { RegenerateFingerprintDialog, TrashProfilesDialog, type ConfirmTarget } from '../profile-delete-dialogs';
import { buildProfileColumns } from './columns';

interface ProfileTableProps {
  onAdd: () => void;
  onTotalChange?: (total: number) => void;
}

/** Active profiles: filters, realtime status, open/close, bulk edit, edit/regenerate/trash dialogs. */
export function ProfileTable({ onAdd, onTotalChange }: ProfileTableProps) {
  const { t } = useTranslation();
  const statuses = useProfileStatusMap();
  const { open, close, focus, openMany, closeMany } = useProfileMutations();
  const { data: allTags } = useProfileTags();

  const [groupId, setGroupId] = useState<number | null>(null);
  const [tag, setTag] = useState<string | null>(null);
  const [editing, setEditing] = useState<Profile | null>(null);
  const [regenerating, setRegenerating] = useState<{ id: number; name: string } | null>(null);
  const [trashing, setTrashing] = useState<ConfirmTarget | null>(null);
  const [bulkEdit, setBulkEdit] = useState<BulkEditTarget | null>(null);
  const [bulkLaunchIds, setBulkLaunchIds] = useState<number[] | null>(null);
  // Clears the table selection once a bulk dialog applied (selection lives inside DataTable).
  const [pendingClear, setPendingClear] = useState<(() => void) | null>(null);

  const filters = useMemo(() => ({ groupId: groupId ?? 0, tag: tag ?? '' }), [groupId, tag]);
  const fetchPage = useMemo(
    () => makeProfilePageFetcher({ groupId: groupId ?? 0, tag: tag ?? '', trashed: false }),
    [groupId, tag],
  );

  const onEdit = useCallback((p: Profile) => setEditing(p), []);
  const onRegenerate = useCallback((p: Profile) => setRegenerating({ id: p.id, name: p.name }), []);
  const onTrash = useCallback((p: Profile) => setTrashing({ ids: [p.id], name: p.name }), []);

  const columns = useMemo(
    () => buildProfileColumns(t, { onOpen: open, onClose: close, onFocus: focus, onEdit, onRegenerate, onTrash }),
    [t, open, close, focus, onEdit, onRegenerate, onTrash],
  );

  const tagOptions = useMemo<Option[]>(() => (allTags ?? []).map((x) => ({ value: x, label: x })), [allTags]);

  const filtersNode = (
    <>
      <GroupSelect value={groupId} onChange={setGroupId} />
      <Select
        showSearch
        allowClear
        variant="filter"
        popupMinWidth={200}
        placeholder={t('profiles.filter.tag')}
        aria-label={t('profiles.filter.tag')}
        options={tagOptions}
        value={tag}
        onChange={(v) => setTag(v == null ? null : String(v))}
      />
    </>
  );

  return (
    <>
      <DataTable<Profile>
        tableId="profiles"
        queryKey={queryKeys.profilesTableActive}
        fetchPage={fetchPage}
        filters={filters}
        columns={columns}
        searchPlaceholder={t('profiles.searchPlaceholder')}
        filtersNode={filtersNode}
        addButton={{ label: t('profiles.new.button'), onClick: onAdd }}
        onTotalChange={onTotalChange}
        bulkActions={(ids, clear) => (
          <BulkBarActions
            items={[
              {
                key: 'open',
                label: t('profiles.bulk.open'),
                icon: 'play',
                primary: true,
                onClick: () => {
                  void openMany(ids.filter((id) => !statuses.has(id)));
                  clear();
                },
              },
              {
                key: 'openOptions',
                label: t('profiles.bulkOpen.action'),
                icon: 'settings',
                onClick: () => {
                  setPendingClear(() => clear);
                  setBulkLaunchIds(ids.filter((id) => !statuses.has(id)));
                },
              },
              {
                key: 'close',
                label: t('profiles.bulk.close'),
                icon: 'square',
                onClick: () => {
                  void closeMany(ids.filter((id) => statuses.has(id)));
                  clear();
                },
              },
              {
                key: 'group',
                label: t('profiles.bulk.group'),
                icon: 'folder',
                separatorBefore: true,
                onClick: () => {
                  setPendingClear(() => clear);
                  setBulkEdit({ kind: 'group', ids });
                },
              },
              {
                key: 'tags',
                label: t('profiles.bulk.tags'),
                icon: 'tag',
                onClick: () => {
                  setPendingClear(() => clear);
                  setBulkEdit({ kind: 'tags', ids });
                },
              },
              {
                key: 'proxy',
                label: t('profiles.bulk.proxy'),
                icon: 'globe',
                onClick: () => {
                  setPendingClear(() => clear);
                  setBulkEdit({ kind: 'proxy', ids });
                },
              },
              {
                key: 'trash',
                label: t('profiles.bulk.trash'),
                icon: 'trash',
                danger: true,
                separatorBefore: true,
                // Tracked (starting/running) profiles cannot be trashed.
                onClick: () => {
                  setPendingClear(() => clear);
                  setTrashing({ ids: ids.filter((id) => !statuses.has(id)) });
                },
              },
            ]}
          />
        )}
      />

      <ProfileEditDialog profile={editing} onClose={() => setEditing(null)} />
      <RegenerateFingerprintDialog target={regenerating} onClose={() => setRegenerating(null)} />
      <TrashProfilesDialog
        target={trashing && trashing.ids.length > 0 ? trashing : null}
        onClose={(done) => {
          if (done) pendingClear?.();
          setTrashing(null);
        }}
      />
      <BulkLaunchModal
        open={bulkLaunchIds !== null}
        ids={bulkLaunchIds ?? []}
        onOpenChange={(o) => !o && setBulkLaunchIds(null)}
        onDone={() => pendingClear?.()}
      />
      <ProfileBulkEditModal
        target={bulkEdit}
        onClose={(applied) => {
          if (applied) pendingClear?.();
          setBulkEdit(null);
        }}
      />
    </>
  );
}
