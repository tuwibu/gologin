import { useCallback, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { BulkBarActions, Progress } from '@tuwibu/fluentkit-react';
import { DataTable } from '@/components/table';
import { queryKeys } from '@/lib/query-keys';
import { fetchProxyPage, useProxyChecks, type Proxy } from '../hooks/use-proxies';
import { buildProxyColumns } from './proxy-columns';
import { ProxyEditDialog } from './proxy-edit-dialog';
import { ProxyDeleteDialog, type ProxyDeleteTarget } from './proxy-delete-dialog';

interface ProxyTableProps {
  onAdd: () => void;
  onTotalChange?: (total: number) => void;
}

/** Saved proxies: status/country/IP columns, check one or many, edit, delete. */
export function ProxyTable({ onAdd, onTotalChange }: ProxyTableProps) {
  const { t } = useTranslation();
  const { checking, progress, checkOne, checkMany } = useProxyChecks();
  const [editing, setEditing] = useState<Proxy | null>(null);
  const [deleting, setDeleting] = useState<ProxyDeleteTarget | null>(null);
  // Clears the table selection once the delete dialog confirmed (selection lives inside DataTable).
  const [pendingClear, setPendingClear] = useState<(() => void) | null>(null);

  const onEdit = useCallback((p: Proxy) => setEditing(p), []);
  const onDelete = useCallback((p: Proxy) => setDeleting({ ids: [p.id], address: p.address }), []);

  const columns = useMemo(
    () => buildProxyColumns(t, { onCheck: (id) => void checkOne(id), onEdit, onDelete, checking }),
    [t, checkOne, onEdit, onDelete, checking],
  );

  const running = progress != null;

  return (
    <>
      <DataTable<Proxy>
        tableId="proxies"
        queryKey={queryKeys.proxies}
        fetchPage={fetchProxyPage}
        columns={columns}
        searchPlaceholder={t('proxies.searchPlaceholder')}
        addButton={{ label: t('proxies.new.button'), onClick: onAdd }}
        onTotalChange={onTotalChange}
        leadingActions={
          progress && (
            <div className="flex items-center gap-2" style={{ minWidth: 200 }} aria-live="polite">
              <Progress value={progress.total > 0 ? (progress.done / progress.total) * 100 : 0} />
              <span style={{ fontSize: 12, color: 'var(--fk-muted)', whiteSpace: 'nowrap' }}>
                {t('proxies.check.progress', { done: progress.done, total: progress.total })}
              </span>
            </div>
          )
        }
        bulkActions={(ids, clear) => (
          <BulkBarActions
            items={[
              {
                key: 'check',
                label: t('proxies.check.many'),
                icon: 'monitoring',
                primary: true,
                disabled: running,
                onClick: () => {
                  void checkMany(ids);
                  clear();
                },
              },
              {
                key: 'delete',
                label: t('proxies.delete.action'),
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

      <ProxyEditDialog proxy={editing} onClose={() => setEditing(null)} />
      <ProxyDeleteDialog
        target={deleting}
        onClose={(done) => {
          if (done) pendingClear?.();
          setDeleting(null);
        }}
      />
    </>
  );
}
