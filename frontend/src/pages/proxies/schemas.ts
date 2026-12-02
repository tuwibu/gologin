import { z } from 'zod';
import type { TFunction } from 'i18next';

export const PROXY_SCHEMES = ['http', 'socks5'] as const;

const MAX_NAME_LEN = 100;

/** host:port with a port in 1-65535 (same rule Go applies in proxy.ValidateAddress). */
export function isValidAddress(raw: string): boolean {
  const s = raw.trim();
  const i = s.lastIndexOf(':');
  if (i <= 0) return false;
  const host = s.slice(0, i);
  const port = s.slice(i + 1);
  const n = Number(port);
  return !/[@/\s]/.test(host) && /^\d+$/.test(port) && n >= 1 && n <= 65535;
}

/** Form for a single saved proxy (create + edit). */
export function proxyFormSchema(t: TFunction) {
  return z.object({
    name: z.string().trim().max(MAX_NAME_LEN, t('proxies.validation.nameTooLong', { max: MAX_NAME_LEN })),
    scheme: z.enum(PROXY_SCHEMES),
    address: z.string().refine(isValidAddress, { message: t('proxies.validation.addressInvalid') }),
    username: z.string(),
    password: z.string(),
  });
}
export type ProxyFormValues = z.infer<ReturnType<typeof proxyFormSchema>>;

export const PROXY_FORM_DEFAULTS: ProxyFormValues = {
  name: '',
  scheme: 'http',
  address: '',
  username: '',
  password: '',
};

/** Bulk import form: pasted text, the format its lines use, and the scheme given to all of them. */
export const bulkProxyFormSchema = z.object({
  text: z.string(),
  format: z.enum(['host_port', 'host_port_user_pass', 'user_pass_at_host']),
  scheme: z.enum(PROXY_SCHEMES),
});
export type BulkProxyFormValues = z.infer<typeof bulkProxyFormSchema>;

export const BULK_PROXY_DEFAULTS: BulkProxyFormValues = { text: '', format: 'host_port', scheme: 'http' };
