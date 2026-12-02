import { useCallback, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from '@tuwibu/fluentkit-react';
import { useTranslation } from 'react-i18next';
import { api, errorMessage } from '@/lib/api';
import { queryKeys } from '@/lib/query-keys';
import type { TablePage, TablePageParams } from '@/components/table';
import type { ProxyInput } from '../../../../bindings/gologin/models.js';
import type { Proxy } from '../../../../bindings/gologin/pkg/store/models.js';

export type { Proxy };

/** Proxies per CheckProxies call: Go checks one call's batch concurrently, so a chunk is also the progress step. */
const CHECK_CHUNK = 10;

const matches = (p: Proxy, q: string) =>
  [p.name, p.address, p.username, p.publicIp, p.country, p.scheme].some((v) => v?.toLowerCase().includes(q));

/** ListProxies returns every proxy, so paging + search happen here. */
export async function fetchProxyPage({ current, pageSize, search }: TablePageParams): Promise<TablePage<Proxy>> {
  const all = (await api.ListProxies()) ?? [];
  const q = search.trim().toLowerCase();
  const rows = q ? all.filter((p) => matches(p, q)) : all;
  return { data: rows.slice((current - 1) * pageSize, current * pageSize), total: rows.length };
}

/** Proxy writes. Profiles show the linked proxy, so every write also refreshes ['profiles']. */
export function useProxyMutations() {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const refresh = useCallback(() => {
    void qc.invalidateQueries({ queryKey: queryKeys.proxies });
    void qc.invalidateQueries({ queryKey: queryKeys.profilesAll });
  }, [qc]);
  const onError = useCallback((err: unknown) => toast.error(errorMessage(err, t('common.error'))), [t]);

  const create = useMutation({
    mutationFn: (input: ProxyInput) => api.CreateProxy(input),
    onSuccess: () => {
      toast.success(t('proxies.toast.created'));
      refresh();
    },
    onError,
  });
  const update = useMutation({
    mutationFn: ({ id, input }: { id: number; input: ProxyInput }) => api.UpdateProxy(id, input),
    onSuccess: () => {
      toast.success(t('proxies.toast.updated'));
      refresh();
    },
    onError,
  });
  // Import errors are shown inline in the modal.
  const importText = useMutation({
    mutationFn: (text: string) => api.ImportProxies(text),
    onSettled: refresh,
  });
  const remove = useMutation({
    mutationFn: (ids: number[]) => api.DeleteProxies(ids),
    onSuccess: (_d, ids) => {
      toast.success(t('proxies.toast.deleted', { count: ids.length }));
      refresh();
    },
    onError,
  });
  return { create, update, importText, remove };
}

export interface CheckProgress {
  done: number;
  total: number;
}

/**
 * Live checks. `checking` holds the ids in flight (row spinners); `progress` is set during a
 * multi-proxy run and advances after each chunk, with the table refreshed per chunk.
 */
export function useProxyChecks() {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const [checking, setChecking] = useState<ReadonlySet<number>>(new Set());
  const [progress, setProgress] = useState<CheckProgress | null>(null);

  const mark = (ids: number[], on: boolean) =>
    setChecking((s) => {
      const next = new Set(s);
      ids.forEach((id) => (on ? next.add(id) : next.delete(id)));
      return next;
    });
  const refresh = useCallback(() => void qc.invalidateQueries({ queryKey: queryKeys.proxies }), [qc]);

  const checkOne = useCallback(
    async (id: number) => {
      mark([id], true);
      try {
        const p = await api.CheckProxy(id);
        if (p.status === 'live') toast.success(t('proxies.check.alive', { ip: p.publicIp, country: p.country }));
        else toast.warning(t('proxies.check.dead'));
      } catch (err) {
        toast.error(errorMessage(err, t('proxies.check.failed')));
      } finally {
        mark([id], false);
        refresh();
      }
    },
    [refresh, t],
  );

  const checkMany = useCallback(
    async (ids: number[]) => {
      if (ids.length === 0) return;
      setProgress({ done: 0, total: ids.length });
      mark(ids, true);
      let alive = 0;
      let done = 0;
      try {
        for (let i = 0; i < ids.length; i += CHECK_CHUNK) {
          const chunk = ids.slice(i, i + CHECK_CHUNK);
          const res = await api.CheckProxies(chunk);
          alive += res.filter((p) => p.status === 'live').length;
          done += chunk.length;
          mark(chunk, false);
          setProgress({ done, total: ids.length });
          refresh();
        }
        toast.success(t('proxies.check.batchDone', { alive, total: ids.length }));
      } catch (err) {
        toast.error(errorMessage(err, t('proxies.check.failed')));
      } finally {
        mark(ids, false);
        setProgress(null);
        refresh();
      }
    },
    [refresh, t],
  );

  return { checking, progress, checkOne, checkMany };
}
