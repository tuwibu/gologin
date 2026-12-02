import { useEffect, useRef } from 'react';
import { EventsOn } from '@/lib/wails-runtime';

/** Subscribe to a Go event for the component's lifetime. The latest `cb` is always called. */
export function useWailsEvent<T>(name: string, cb: (payload: T) => void): void {
  const ref = useRef(cb);
  ref.current = cb;
  useEffect(() => EventsOn<T>(name, (p) => ref.current(p)), [name]);
}
