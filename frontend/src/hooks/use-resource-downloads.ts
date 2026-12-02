import { useState } from 'react';
import { toast } from '@tuwibu/fluentkit-react';
import { useTranslation } from 'react-i18next';
import { useWailsEvent } from '@/hooks/use-wails-event';
import { WAILS_EVENTS, type ResourceEvent } from '@/types/wails-events';

/** Active browser downloads (from resource:*). Also toasts failures. Mount once (StatusBar). */
export function useResourceDownloads(): ResourceEvent[] {
  const { t } = useTranslation();
  const [active, setActive] = useState<Record<string, ResourceEvent>>({});

  const upsert = (ev: ResourceEvent) => setActive((m) => ({ ...m, [ev.key]: ev }));
  const remove = (key: string) =>
    setActive((m) => {
      const { [key]: _gone, ...rest } = m;
      return rest;
    });

  useWailsEvent<ResourceEvent>(WAILS_EVENTS.RESOURCE_START, upsert);
  useWailsEvent<ResourceEvent>(WAILS_EVENTS.RESOURCE_PROGRESS, upsert);
  useWailsEvent<ResourceEvent>(WAILS_EVENTS.RESOURCE_FINISH, (ev) => remove(ev.key));
  useWailsEvent<ResourceEvent>(WAILS_EVENTS.RESOURCE_ERROR, (ev) => {
    remove(ev.key);
    toast.error(t('status.downloadFailed', { title: ev.title, message: ev.description }));
  });

  return Object.values(active);
}
