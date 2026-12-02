import { useTranslation } from 'react-i18next';
import { Badge } from '@tuwibu/fluentkit-react';
import { CountryFlag } from '@/components/country-flag';

interface ProxyCellProps {
  scheme?: string;
  address?: string;
  /** ISO 3166-1 alpha-2, as stored on the proxy after a check. */
  country?: string;
}

/** scheme + address (credentials never shown) + country flag; empty address = direct connection. */
export function ProxyCell({ scheme, address, country }: ProxyCellProps) {
  const { t } = useTranslation();
  if (!address) {
    return <span style={{ color: 'var(--fk-muted)', fontStyle: 'italic' }}>{t('profiles.proxy.direct')}</span>;
  }
  return (
    <span className="inline-flex items-center gap-1.5 min-w-0" title={`${scheme ?? 'http'}://${address}`}>
      <CountryFlag code={country} size={12} />
      <Badge tone={scheme === 'socks5' ? 'violet' : 'default'}>{(scheme ?? 'http').toUpperCase()}</Badge>
      <span className="truncate">{address}</span>
    </span>
  );
}

/** scheme + address from a raw proxy string (any accepted format) with the credentials removed. */
export function parseProxyDisplay(raw: string): { scheme: string; address: string } {
  let s = raw.trim();
  let scheme = 'http';
  const m = /^(https?|socks5):\/\//i.exec(s);
  if (m) {
    scheme = m[1].toLowerCase() === 'socks5' ? 'socks5' : 'http';
    s = s.slice(m[0].length);
  }
  const at = s.lastIndexOf('@');
  if (at >= 0) return { scheme, address: s.slice(at + 1) };
  const parts = s.split(':');
  return { scheme, address: parts.length >= 2 ? `${parts[0]}:${parts[1]}` : s };
}
