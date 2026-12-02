import { useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Badge, Button, ConfirmDialog, Progress, type ColumnType } from '@tuwibu/fluentkit-react';
import { DataTable } from '@/components/table';
import { queryKeys } from '@/lib/query-keys';
import { makeBrowserPageFetcher, useBrowserDownloads, useBrowserMutations, type BrowserVersion } from '../hooks/use-browsers';

interface BrowserTableProps {
  onTotalChange?: (total: number) => void;
}

/** Browser builds: installed badge, download with live progress, delete with confirmation. */
export function BrowserTable({ onTotalChange }: BrowserTableProps) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const progress = useBrowserDownloads();
  const { download, remove } = useBrowserMutations();
  const [deleting, setDeleting] = useState<string | null>(null);

  const fetchPage = useMemo(() => makeBrowserPageFetcher(qc), [qc]);
  // Versions whose download call is in flight but no progress event has arrived yet still count as busy.
  const downloadingVersion = download.isPending ? download.variables : undefined;

  const columns = useMemo<ColumnType<BrowserVersion>[]>(
    () => [
      { key: 'version', title: t('browsers.col.version'), width: 200, render: (_v, b) => <span className="font-medium">{b.version}</span> },
      {
        key: 'status',
        title: t('browsers.col.status'),
        width: 260,
        render: (_v, b) => {
          const pct = progress[b.version];
          if (pct != null || downloadingVersion === b.version) {
            return (
              <div className="flex items-center gap-2" style={{ minWidth: 160 }} aria-live="polite">
                <Progress value={pct ?? 0} />
                <span style={{ fontSize: 12, color: 'var(--fk-muted)', whiteSpace: 'nowrap' }}>{Math.round(pct ?? 0)}%</span>
              </div>
            );
          }
          return b.installed ? (
            <Badge dot tone="success">
              {t('browsers.installed')}
            </Badge>
          ) : (
            <Badge dot>{t('browsers.notInstalled')}</Badge>
          );
        },
      },
      {
        key: 'actions',
        title: t('browsers.col.actions'),
        width: 160,
        fixed: 'right',
        resizable: false,
        render: (_v, b) => {
          const busy = progress[b.version] != null || downloadingVersion === b.version;
          return b.installed ? (
            <Button variant="ghost" size="sm" danger icon="trash" disabled={busy} onClick={() => setDeleting(b.version)}>
              {t('browsers.delete.action')}
            </Button>
          ) : (
            <Button variant="outline" size="sm" icon="download" disabled={busy} onClick={() => download.mutate(b.version)}>
              {t('browsers.download')}
            </Button>
          );
        },
      },
    ],
    [t, progress, downloadingVersion, download],
  );

  return (
    <>
      <DataTable<BrowserVersion>
        tableId="browsers"
        queryKey={queryKeys.browserVersions}
        fetchPage={fetchPage}
        rowKey="version"
        columns={columns}
        enableRowSelection={false}
        searchPlaceholder={t('browsers.searchPlaceholder')}
        onTotalChange={onTotalChange}
      />
      <ConfirmDialog
        open={deleting != null}
        onOpenChange={(o) => !o && setDeleting(null)}
        title={t('browsers.delete.title')}
        description={t('browsers.delete.body', { version: deleting ?? '' })}
        confirmText={t('browsers.delete.confirm')}
        danger
        loading={remove.isPending}
        onConfirm={() => {
          if (deleting) remove.mutate(deleting, { onSettled: () => setDeleting(null) });
        }}
      />
    </>
  );
}
