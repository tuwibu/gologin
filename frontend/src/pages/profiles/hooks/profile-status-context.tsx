import { createContext, useContext, useMemo, useState, type PropsWithChildren } from 'react';
import { useRunningProfiles } from '@/hooks/use-running-profiles';
import { useWailsEvent } from '@/hooks/use-wails-event';
import { WAILS_EVENTS, type ProfileStatusEvent } from '@/types/wails-events';
import { Status } from '../../../../bindings/gologin/pkg/profile/models.js';

export interface ProfileRuntime {
  status: Status;
  /** Message of the last failure, only when status === 'error'. */
  error?: string;
}

const StatusContext = createContext<ReadonlyMap<number, ProfileRuntime>>(new Map());

/**
 * Runtime status per profile id: the backend's running set as baseline, overridden by every
 * `profile:status` event so cells update instantly. Absent id = idle. Mount once around the tables.
 */
export function ProfileStatusProvider({ children }: PropsWithChildren) {
  const { data: running } = useRunningProfiles();
  const [live, setLive] = useState<ReadonlyMap<number, ProfileRuntime>>(new Map());

  useWailsEvent<ProfileStatusEvent>(WAILS_EVENTS.PROFILE_STATUS, (ev) => {
    setLive((prev) => {
      const next = new Map(prev);
      next.set(ev.id, { status: ev.status, error: ev.error });
      return next;
    });
  });

  const merged = useMemo(() => {
    const m = new Map<number, ProfileRuntime>();
    for (const info of running ?? []) m.set(info.id, { status: info.status });
    for (const [id, rt] of live) {
      if (rt.status === Status.StatusIdle) m.delete(id);
      else m.set(id, rt);
    }
    return m;
  }, [running, live]);

  return <StatusContext.Provider value={merged}>{children}</StatusContext.Provider>;
}

/** Runtime of one profile; undefined = idle. */
export function useProfileStatus(id: number): ProfileRuntime | undefined {
  return useContext(StatusContext).get(id);
}

/** The whole id -> runtime map (non-idle profiles only). */
export function useProfileStatusMap(): ReadonlyMap<number, ProfileRuntime> {
  return useContext(StatusContext);
}
