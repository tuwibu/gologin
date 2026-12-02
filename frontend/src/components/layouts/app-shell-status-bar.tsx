import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { StatusBar, StatusBarItem, StatusBarStat } from '@tuwibu/fluentkit-react';
import { isWails } from '@/lib/wails-runtime';
import { useWailsEvent } from '@/hooks/use-wails-event';
import { useRunningProfiles } from '@/hooks/use-running-profiles';
import { useResourceDownloads } from '@/hooks/use-resource-downloads';
import { WAILS_EVENTS, type SystemStats } from '@/types/wails-events';

const fmt1 = (v: number) => v.toFixed(1);

interface Props {
  /** App version string, resolved by AppShell. */
  version?: string;
}

/** CPU/RAM (system:stats), running profiles, browser download progress (resource:*), app version. */
export function AppStatusBar({ version }: Props) {
  const { t } = useTranslation();
  const [stats, setStats] = useState<SystemStats | null>(null);
  useWailsEvent<SystemStats>(WAILS_EVENTS.SYSTEM_STATS, setStats);
  const { data: running } = useRunningProfiles();
  const downloads = useResourceDownloads();

  const runningCount = running?.filter((p) => p.status === 'running').length ?? 0;

  return (
    <StatusBar>
      {isWails() && (
        <>
          <StatusBarStat
            label="RAM"
            value={stats && `${stats.ramUsedMb}/${stats.ramTotalMb} MB (${fmt1(stats.ramPct)}%)`}
          />
          <StatusBarStat label="CPU" value={stats && `${fmt1(stats.cpuPct)}%`} />
        </>
      )}
      <StatusBarItem tone={runningCount > 0 ? 'success' : undefined}>{t('status.running', { count: runningCount })}</StatusBarItem>
      {downloads.map((d) => (
        <StatusBarItem key={d.key} tone="warning">
          {t('status.downloading', { title: d.title, percent: Math.round(d.progress) })}
        </StatusBarItem>
      ))}
      <span style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 16 }}>
        {version && <span>v{version}</span>}
      </span>
    </StatusBar>
  );
}
