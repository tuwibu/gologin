import type { TFunction } from 'i18next';
import { Badge, Button, type ColumnType, type Tone } from '@tuwibu/fluentkit-react';
import { CountryFlag } from '@/components/country-flag';
import type { Proxy } from '../hooks/use-proxies';

export interface ProxyRowHandlers {
  onCheck: (id: number) => void;
  onEdit: (p: Proxy) => void;
  onDelete: (p: Proxy) => void;
  /** Ids of proxies being checked right now (row spinner). */
  checking: ReadonlySet<number>;
}

const STATUS_TONE: Record<string, Tone> = { live: 'success', die: 'destructive', pending: 'default' };
const muted = <span style={{ color: 'var(--fk-muted)' }}>-</span>;

/** Columns of the saved-proxy list. Handlers must be referentially stable (see ProxyTable). */
export function buildProxyColumns(t: TFunction, h: ProxyRowHandlers): ColumnType<Proxy>[] {
  return [
    {
      key: 'scheme',
      title: t('proxies.col.scheme'),
      width: 100,
      render: (_v, p) => <Badge tone={p.scheme === 'socks5' ? 'violet' : 'default'}>{(p.scheme || 'http').toUpperCase()}</Badge>,
    },
    {
      key: 'address',
      title: t('proxies.col.address'),
      width: 220,
      maxWidth: 420,
      render: (_v, p) => (
        <span className="flex flex-col min-w-0">
          <span className="truncate font-medium" title={p.address}>
            {p.address}
          </span>
          {p.name && p.name !== p.address && (
            <span className="truncate" style={{ fontSize: 12, color: 'var(--fk-muted)' }} title={p.name}>
              {p.name}
            </span>
          )}
        </span>
      ),
    },
    { key: 'username', title: t('proxies.col.username'), width: 140, responsive: 'md', render: (_v, p) => p.username || muted },
    {
      key: 'status',
      title: t('proxies.col.status'),
      width: 120,
      render: (_v, p) => (
        <Badge dot tone={STATUS_TONE[p.status] ?? 'default'}>
          {t(`proxies.status.${STATUS_TONE[p.status] ? p.status : 'pending'}`)}
        </Badge>
      ),
    },
    {
      key: 'country',
      title: t('proxies.col.country'),
      width: 110,
      responsive: 'md',
      render: (_v, p) =>
        p.country ? (
          <span className="inline-flex items-center gap-1.5" title={p.country.toUpperCase()}>
            <CountryFlag code={p.country} />
            {p.country.toUpperCase()}
          </span>
        ) : (
          muted
        ),
    },
    { key: 'publicIp', title: t('proxies.col.publicIp'), width: 140, responsive: 'lg', render: (_v, p) => p.publicIp || muted },
    {
      key: 'lastCheckedAt',
      title: t('proxies.col.lastChecked'),
      width: 170,
      responsive: 'lg',
      render: (_v, p) => (p.lastCheckedAt ? new Date(p.lastCheckedAt).toLocaleString() : muted),
    },
    {
      key: 'actions',
      title: t('proxies.col.actions'),
      width: 130,
      fixed: 'right',
      resizable: false,
      render: (_v, p) => (
        <div className="flex items-center gap-1">
          <Button
            variant="ghost"
            size="sm"
            iconOnly
            icon="monitoring"
            loading={h.checking.has(p.id)}
            title={t('proxies.check.one')}
            aria-label={t('proxies.check.one')}
            onClick={() => h.onCheck(p.id)}
          />
          <Button variant="ghost" size="sm" iconOnly icon="edit" title={t('common.edit')} aria-label={t('common.edit')} onClick={() => h.onEdit(p)} />
          <Button
            variant="ghost"
            size="sm"
            iconOnly
            danger
            icon="trash"
            title={t('proxies.delete.action')}
            aria-label={t('proxies.delete.action')}
            onClick={() => h.onDelete(p)}
          />
        </div>
      ),
    },
  ];
}
