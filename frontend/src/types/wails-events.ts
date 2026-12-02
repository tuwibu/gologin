import type { Status } from '../../bindings/gologin/pkg/profile/models.js';

// Payloads of events emitted by the Go backend. Names mirror the constants in Go
// (profile.EventStatus, resource.Event*, EventBulkProgress in bindings_profile_data.go, app.go).
export const WAILS_EVENTS = {
  PROFILE_STATUS: 'profile:status',
  PROFILE_BULK_PROGRESS: 'profile:bulk-progress',
  PROFILE_BULK_OPEN_PROGRESS: 'profile:bulk-open-progress',
  SYSTEM_STATS: 'system:stats',
  RESOURCE_START: 'resource:start',
  RESOURCE_PROGRESS: 'resource:progress',
  RESOURCE_ERROR: 'resource:error',
  RESOURCE_FINISH: 'resource:finish',
} as const;

/** profile.StatusEvent — `error` only present when status === 'error'. */
export interface ProfileStatusEvent {
  id: number;
  status: Status;
  error?: string;
}

export interface BulkProgressEvent {
  done: number;
  total: number;
}

/** profile.BulkProgress — payload of a bulk launch; `done` includes failed and skipped items. */
export interface BulkOpenProgressEvent {
  done: number;
  total: number;
  failed: number;
}

/** system.Stats */
export interface SystemStats {
  ramPct: number;
  ramUsedMb: number;
  ramTotalMb: number;
  cpuPct: number;
  netUpKBs: number;
  netDownKBs: number;
}

/** resource.ResourceEvent — shared by start/progress/error/finish.
 * `progress` is 0..100; `description` is the phase label (or the message on error). */
export interface ResourceEvent {
  key: string;
  title: string;
  description: string;
  progress: number;
}
