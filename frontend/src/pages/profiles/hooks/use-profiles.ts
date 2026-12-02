import { useCallback, useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from '@tuwibu/fluentkit-react';
import { useTranslation } from 'react-i18next';
import { api, errorMessage } from '@/lib/api';
import { queryKeys } from '@/lib/query-keys';
import { useWailsEvent } from '@/hooks/use-wails-event';
import { WAILS_EVENTS, type BulkProgressEvent } from '@/types/wails-events';
import type { TablePageParams, TablePage } from '@/components/table';
import type {
  BulkCreateInput,
  BulkPatchInput,
  BulkResult,
  CreateProfileInput,
  UpdateProfileInput,
} from '../../../../bindings/gologin/models.js';
import type { Profile } from '../../../../bindings/gologin/pkg/store/models.js';

export type { Profile };

export interface ProfileTableFilter {
  /** 0 = any group. */
  groupId: number;
  /** '' = any tag. */
  tag: string;
  trashed: boolean;
}

/** Page fetcher for the profile tables (active list or trash). */
export function makeProfilePageFetcher(f: ProfileTableFilter) {
  return async ({ current, pageSize, search }: TablePageParams): Promise<TablePage<Profile>> => {
    const res = await api.ListProfiles({
      groupId: f.groupId,
      tag: f.tag,
      search,
      trashed: f.trashed,
      limit: pageSize,
      offset: (current - 1) * pageSize,
    });
    return { data: res.items ?? [], total: res.total };
  };
}

export function useProfileTags() {
  return useQuery({ queryKey: queryKeys.profileTags, queryFn: () => api.ListTags() });
}

/** Saved proxies (id, scheme, address, country...). */
export function useProxies() {
  return useQuery({ queryKey: queryKeys.proxies, queryFn: () => api.ListProxies() });
}

/** Downloadable browser versions, newest first, flagged installed/offline. */
export function useBrowserVersions() {
  return useQuery({ queryKey: queryKeys.browserVersions, queryFn: () => api.ListBrowserVersions(), staleTime: 60_000 });
}

/** Null-filled update payload: Go treats null as "leave unchanged". */
export function updateInput(patch: Partial<UpdateProfileInput>): UpdateProfileInput {
  return {
    name: null,
    groupId: null,
    tags: null,
    note: null,
    proxyId: null,
    proxyStr: null,
    browserVersion: null,
    enableWebrtc: null,
    ...patch,
  };
}

export function bulkPatchInput(patch: Partial<BulkPatchInput>): BulkPatchInput {
  return { groupId: null, tags: null, proxyId: null, proxyStr: null, ...patch };
}

/** Live progress of a running bulk create/import (profile:bulk-progress); null when idle. */
export function useBulkProgress(active: boolean): BulkProgressEvent | null {
  const [progress, setProgress] = useState<BulkProgressEvent | null>(null);
  useWailsEvent<BulkProgressEvent>(WAILS_EVENTS.PROFILE_BULK_PROGRESS, (p) => {
    if (active) setProgress(p);
  });
  useEffect(() => {
    if (!active) setProgress(null);
  }, [active]);
  return active ? progress : null;
}

/** All profile write operations + Open/Close/Focus. Errors toast here; success toasts for single actions too. */
export function useProfileMutations() {
  const { t } = useTranslation();
  const qc = useQueryClient();

  const refresh = useCallback(() => {
    void qc.invalidateQueries({ queryKey: queryKeys.profilesAll });
    void qc.invalidateQueries({ queryKey: queryKeys.groups });
  }, [qc]);
  const onError = useCallback((err: unknown) => toast.error(errorMessage(err, t('common.error'))), [t]);

  const create = useMutation({
    mutationFn: (input: CreateProfileInput) => api.CreateProfile(input),
    onSuccess: () => {
      toast.success(t('profiles.toast.created'));
      refresh();
    },
    onError,
  });

  // Bulk/import errors are surfaced inline in the modal (BulkResult.failed + thrown message), not toasted here.
  const createBulk = useMutation({
    mutationFn: (input: BulkCreateInput): Promise<BulkResult> => api.CreateProfilesBulk(input),
    onSettled: refresh,
  });
  const importLines = useMutation({
    mutationFn: (lines: string[]): Promise<BulkResult> => api.ImportProfiles(lines),
    onSettled: refresh,
  });

  const update = useMutation({
    mutationFn: ({ id, patch }: { id: number; patch: UpdateProfileInput }) => api.UpdateProfile(id, patch),
    onSuccess: () => {
      toast.success(t('profiles.toast.updated'));
      refresh();
    },
    onError,
  });
  const updateBulk = useMutation({
    mutationFn: ({ ids, patch }: { ids: number[]; patch: BulkPatchInput }) => api.UpdateProfilesBulk(ids, patch),
    onSuccess: (_d, v) => {
      toast.success(t('profiles.toast.updatedMany', { count: v.ids.length }));
      refresh();
    },
    onError,
  });

  const trash = useMutation({
    mutationFn: (ids: number[]) => api.TrashProfiles(ids),
    onSuccess: (_d, ids) => {
      toast.success(t('profiles.toast.trashed', { count: ids.length }));
      refresh();
    },
    onError,
  });
  const restore = useMutation({
    mutationFn: (ids: number[]) => api.RestoreProfiles(ids),
    onSuccess: (_d, ids) => {
      toast.success(t('profiles.toast.restored', { count: ids.length }));
      refresh();
    },
    onError,
  });
  const deletePermanently = useMutation({
    mutationFn: (ids: number[]) => api.DeleteProfilesPermanently(ids),
    onSuccess: (_d, ids) => {
      toast.success(t('profiles.toast.deleted', { count: ids.length }));
      refresh();
    },
    onError,
  });
  const regenerate = useMutation({
    mutationFn: (id: number) => api.RegenerateFingerprint(id),
    onSuccess: () => {
      toast.success(t('profiles.toast.fingerprintRegenerated'));
      refresh();
    },
    onError,
  });

  // Status changes arrive through profile:status events, so these only report launch errors.
  const open = useCallback((id: number) => api.OpenProfile(id).catch(onError), [onError]);
  const close = useCallback((id: number) => api.CloseProfile(id).catch(onError), [onError]);
  const focus = useCallback((id: number) => api.FocusProfile(id).catch(onError), [onError]);

  /** Fire open/close for many ids; Go limits concurrency. Reports how many failed. */
  const runMany = useCallback(
    async (ids: number[], fn: (id: number) => Promise<unknown>) => {
      const results = await Promise.allSettled(ids.map((id) => fn(id)));
      const failed = results.filter((r) => r.status === 'rejected').length;
      if (failed > 0) toast.error(t('profiles.toast.someFailed', { count: failed }));
    },
    [t],
  );
  const openMany = useCallback((ids: number[]) => runMany(ids, (id) => api.OpenProfile(id)), [runMany]);
  const closeMany = useCallback((ids: number[]) => runMany(ids, (id) => api.CloseProfile(id)), [runMany]);

  return {
    create,
    createBulk,
    importLines,
    update,
    updateBulk,
    trash,
    restore,
    deletePermanently,
    regenerate,
    open,
    close,
    focus,
    openMany,
    closeMany,
  };
}
