import { useCallback, useState } from 'react';
import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { toast } from '@tuwibu/fluentkit-react';
import { useTranslation } from 'react-i18next';
import { api, errorMessage } from '@/lib/api';
import { queryKeys } from '@/lib/query-keys';
import { useWailsEvent } from '@/hooks/use-wails-event';
import { WAILS_EVENTS, type ResourceEvent } from '@/types/wails-events';
import type { TablePage, TablePageParams } from '@/components/table';
import type { BrowserVersion } from '../../../../bindings/gologin/models.js';

export type { BrowserVersion };

/** Same query (key + staleTime) as useBrowserVersions in the profiles hooks, so the table and the banner share one fetch. */
const versionsQuery = {
  queryKey: queryKeys.browserVersions,
  queryFn: () => api.ListBrowserVersions(),
  staleTime: 60_000,
};

/** ListBrowserVersions returns every version, so paging + search happen here. */
export function makeBrowserPageFetcher(qc: QueryClient) {
  return async ({ current, pageSize, search }: TablePageParams): Promise<TablePage<BrowserVersion>> => {
    const all = (await qc.fetchQuery(versionsQuery)) ?? [];
    const q = search.trim().toLowerCase();
    const rows = q ? all.filter((v) => v.version.toLowerCase().includes(q)) : all;
    return { data: rows.slice((current - 1) * pageSize, current * pageSize), total: rows.length };
  };
}

/** Folder holding profiles, browsers and the database. */
export function useDataDir() {
  return useQuery({ queryKey: ['data-dir'], queryFn: () => api.GetDataDir(), staleTime: Infinity });
}

/** Progress (0..100) of in-flight browser downloads keyed by version, from the resource:* events. */
export function useBrowserDownloads(): Record<string, number> {
  const qc = useQueryClient();
  const [active, setActive] = useState<Record<string, number>>({});

  // Event key is "<folder>-<version>" (resource.NewSetup); folder has no dash.
  const versionOf = (key: string) => key.slice(key.indexOf('-') + 1);
  const upsert = (ev: ResourceEvent) => setActive((m) => ({ ...m, [versionOf(ev.key)]: ev.progress }));
  const remove = (ev: ResourceEvent) =>
    setActive((m) => {
      const { [versionOf(ev.key)]: _gone, ...rest } = m;
      return rest;
    });

  useWailsEvent<ResourceEvent>(WAILS_EVENTS.RESOURCE_START, upsert);
  useWailsEvent<ResourceEvent>(WAILS_EVENTS.RESOURCE_PROGRESS, upsert);
  useWailsEvent<ResourceEvent>(WAILS_EVENTS.RESOURCE_FINISH, (ev) => {
    remove(ev);
    void qc.invalidateQueries({ queryKey: queryKeys.browserVersions });
  });
  // The failure toast comes from the status bar's useResourceDownloads.
  useWailsEvent<ResourceEvent>(WAILS_EVENTS.RESOURCE_ERROR, remove);
  return active;
}

/** Download / delete a browser version. Errors toast here. */
export function useBrowserMutations() {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const refresh = useCallback(() => void qc.invalidateQueries({ queryKey: queryKeys.browserVersions }), [qc]);
  const onError = useCallback((err: unknown) => toast.error(errorMessage(err, t('common.error'))), [t]);

  const download = useMutation({
    mutationFn: (version: string) => api.DownloadBrowser(version),
    onSuccess: (_d, version) => toast.success(t('browsers.toast.downloaded', { version })),
    onError,
    onSettled: refresh,
  });
  const remove = useMutation({
    mutationFn: (version: string) => api.DeleteBrowser(version),
    onSuccess: (_d, version) => toast.success(t('browsers.toast.deleted', { version })),
    onError,
    onSettled: refresh,
  });
  return { download, remove };
}
