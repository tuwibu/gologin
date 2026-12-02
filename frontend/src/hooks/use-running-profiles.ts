import { useEffect, useRef } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { queryKeys } from '@/lib/query-keys';
import { useWailsEvent } from '@/hooks/use-wails-event';
import { WAILS_EVENTS, type ProfileStatusEvent } from '@/types/wails-events';
import { Status, type RunningInfo } from '../../bindings/gologin/pkg/profile/models.js';

/** Trailing delay before the profile list is refetched after launches (bulk launches emit bursts). */
const LIST_REFRESH_DEBOUNCE_MS = 1000;

/** Profiles the backend currently tracks (loading/running/closing...). */
export function useRunningProfiles() {
  return useQuery({ queryKey: queryKeys.runningProfiles, queryFn: () => api.GetRunningProfiles() });
}

/**
 * Mount once. Each profile:status event only patches the running-profiles cache (row status comes
 * from the status context). The profile list is refetched, debounced, once a profile reaches
 * running — the only transition that changes lastOpenedAt / the pinned browserVersion.
 */
export function useRunningProfilesSync() {
  const qc = useQueryClient();
  const timer = useRef<ReturnType<typeof setTimeout>>();
  useEffect(() => () => clearTimeout(timer.current), []);

  useWailsEvent<ProfileStatusEvent>(WAILS_EVENTS.PROFILE_STATUS, (ev) => {
    qc.setQueryData<RunningInfo[]>(queryKeys.runningProfiles, (prev) => {
      const rest = (prev ?? []).filter((r) => r.id !== ev.id);
      if (ev.status === Status.StatusIdle || ev.status === Status.StatusError) return rest;
      const cur = (prev ?? []).find((r) => r.id === ev.id);
      return [...rest, { id: ev.id, pid: 0, version: '', startedAt: Date.now(), ...cur, status: ev.status }].sort(
        (a, b) => a.id - b.id,
      );
    });
    if (ev.status === Status.StatusRunning) {
      clearTimeout(timer.current);
      timer.current = setTimeout(
        () => void qc.invalidateQueries({ queryKey: queryKeys.profilesAll }),
        LIST_REFRESH_DEBOUNCE_MS,
      );
    }
  });
}
