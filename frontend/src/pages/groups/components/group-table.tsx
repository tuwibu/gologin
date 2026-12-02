import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button, type ColumnType } from '@tuwibu/fluentkit-react';
import { DataTable } from '@/components/table';
import { queryKeys } from '@/lib/query-keys';
import { fetchGroupPage, type Group } from '../hooks/use-groups';
import { GroupDeleteDialog } from './group-delete-dialog';
import { GroupFormModal, type GroupFormTarget } from './group-form-modal';

interface GroupTableProps {
  onTotalChange?: (total: number) => void;
}

/** Groups with colour swatch, note and profile count; create/edit/delete (profiles are kept). */
export function GroupTable({ onTotalChange }: GroupTableProps) {
  const { t } = useTranslation();
  const [form, setForm] = useState<GroupFormTarget | null>(null);
  const [deleting, setDeleting] = useState<Group | null>(null);

  const columns = useMemo<ColumnType<Group>[]>(
    () => [
      {
        key: 'name',
        title: t('groups.col.name'),
        width: 240,
        maxWidth: 480,
        render: (_v, g) => (
          <span className="inline-flex items-center gap-2 min-w-0">
            <span
              aria-hidden="true"
              style={{
                width: 14,
                height: 14,
                borderRadius: 4,
                flexShrink: 0,
                background: g.color || 'transparent',
                boxShadow: 'inset 0 0 0 1px var(--fk-card-border)',
              }}
            />
            <span className="truncate font-medium" title={g.name}>
              {g.name}
            </span>
          </span>
        ),
      },
      {
        key: 'note',
        title: t('groups.col.note'),
        width: 320,
        responsive: 'md',
        render: (_v, g) =>
          g.note ? (
            <span className="truncate" title={g.note}>
              {g.note}
            </span>
          ) : (
            <span style={{ color: 'var(--fk-muted)' }}>-</span>
          ),
      },
      { key: 'profileCount', title: t('groups.col.profiles'), width: 110, render: (_v, g) => g.profileCount },
      {
        key: 'actions',
        title: t('groups.col.actions'),
        width: 100,
        fixed: 'right',
        resizable: false,
        render: (_v, g) => (
          <div className="flex items-center gap-1">
            <Button
              variant="ghost"
              size="sm"
              iconOnly
              icon="edit"
              title={t('common.edit')}
              aria-label={t('common.edit')}
              onClick={() => setForm({ group: g })}
            />
            <Button
              variant="ghost"
              size="sm"
              iconOnly
              danger
              icon="trash"
              title={t('groups.delete.action')}
              aria-label={t('groups.delete.action')}
              onClick={() => setDeleting(g)}
            />
          </div>
        ),
      },
    ],
    [t],
  );

  return (
    <>
      <DataTable<Group>
        tableId="groups"
        queryKey={queryKeys.groups}
        fetchPage={fetchGroupPage}
        columns={columns}
        enableRowSelection={false}
        searchPlaceholder={t('groups.searchPlaceholder')}
        addButton={{ label: t('groups.new.button'), onClick: () => setForm({ group: null }) }}
        onTotalChange={onTotalChange}
      />
      <GroupFormModal target={form} onClose={() => setForm(null)} />
      <GroupDeleteDialog group={deleting} onClose={() => setDeleting(null)} />
    </>
  );
}
