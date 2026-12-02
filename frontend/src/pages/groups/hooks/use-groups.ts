import { useCallback } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from '@tuwibu/fluentkit-react';
import { useTranslation } from 'react-i18next';
import { api, errorMessage } from '@/lib/api';
import { queryKeys } from '@/lib/query-keys';
import type { TablePage, TablePageParams } from '@/components/table';
import type { GroupInput } from '../../../../bindings/gologin/models.js';
import type { Group } from '../../../../bindings/gologin/pkg/store/models.js';

export type { Group };

/** ListGroups returns every group, so paging + search happen here. */
export async function fetchGroupPage({ current, pageSize, search }: TablePageParams): Promise<TablePage<Group>> {
  const all = (await api.ListGroups()) ?? [];
  const q = search.trim().toLowerCase();
  const rows = q ? all.filter((g) => g.name.toLowerCase().includes(q) || g.note?.toLowerCase().includes(q)) : all;
  return { data: rows.slice((current - 1) * pageSize, current * pageSize), total: rows.length };
}

/** Group writes. Profiles show their group (name/colour), so ['profiles'] is refreshed too. */
export function useGroupMutations() {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const refresh = useCallback(() => {
    void qc.invalidateQueries({ queryKey: queryKeys.groups });
    void qc.invalidateQueries({ queryKey: queryKeys.profilesAll });
  }, [qc]);
  const onError = useCallback((err: unknown) => toast.error(errorMessage(err, t('common.error'))), [t]);

  const create = useMutation({
    mutationFn: (input: GroupInput) => api.CreateGroup(input),
    onSuccess: () => {
      toast.success(t('groups.toast.created'));
      refresh();
    },
    onError,
  });
  const update = useMutation({
    mutationFn: ({ id, input }: { id: number; input: GroupInput }) => api.UpdateGroup(id, input),
    onSuccess: () => {
      toast.success(t('groups.toast.updated'));
      refresh();
    },
    onError,
  });
  const remove = useMutation({
    mutationFn: (id: number) => api.DeleteGroup(id),
    onSuccess: () => {
      toast.success(t('groups.toast.deleted'));
      refresh();
    },
    onError,
  });
  return { create, update, remove };
}
