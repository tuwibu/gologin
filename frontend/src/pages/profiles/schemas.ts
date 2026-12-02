import { z } from 'zod';
import type { TFunction } from 'i18next';

// Limits mirror the Go-side validation in bindings_profile_data.go.
export const MAX_NAME_LEN = 100;
export const MAX_NOTE_LEN = 2000;
export const MAX_TAGS = 50;
export const MAX_TAG_LEN = 50;
export const MAX_BULK_COUNT = 1000;

/** Non-blank trimmed lines of a textarea. */
export function splitLines(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
}

/**
 * Same formats the Go parser accepts: host:port, host:port:user:pass, user:pass@host:port,
 * optionally prefixed with http://, https:// or socks5://.
 */
export function isValidProxyString(raw: string): boolean {
  let s = raw.trim();
  if (!s) return false;
  s = s.replace(/^(https?|socks5):\/\//i, '');
  const validHostPort = (host: string, port: string) => {
    const n = Number(port);
    return host.length > 0 && /^\d+$/.test(port) && n >= 1 && n <= 65535;
  };
  const at = s.lastIndexOf('@');
  if (at >= 0) {
    if (s.slice(0, at).split(':').length < 2) return false;
    const [host, port, ...rest] = s.slice(at + 1).split(':');
    return rest.length === 0 && validHostPort(host, port ?? '');
  }
  const parts = s.split(':');
  return (parts.length === 2 || parts.length === 4) && validHostPort(parts[0], parts[1]);
}

export interface ImportLine {
  /** 0-based position among the non-blank lines. */
  index: number;
  raw: string;
  name: string;
  proxy: string;
  /** i18n key of the problem, or null when the line is importable. */
  problem: 'profiles.import.problemName' | 'profiles.import.problemProxy' | null;
}

/** Parse `name|proxy` lines for the import preview; the same checks Go applies per line. */
export function parseImportLines(text: string): ImportLine[] {
  return splitLines(text).map((raw, index) => {
    const bar = raw.indexOf('|');
    const name = (bar >= 0 ? raw.slice(0, bar) : raw).trim();
    const proxy = bar >= 0 ? raw.slice(bar + 1).trim() : '';
    let problem: ImportLine['problem'] = null;
    if (name.length < 1 || name.length > MAX_NAME_LEN) problem = 'profiles.import.problemName';
    else if (proxy && !isValidProxyString(proxy)) problem = 'profiles.import.problemProxy';
    return { index, raw, name, proxy, problem };
  });
}

const proxyField = (t: TFunction) =>
  z
    .string()
    .refine((s) => !s.trim() || isValidProxyString(s), { message: t('profiles.validation.proxyInvalid') });

const tagsField = (t: TFunction) =>
  z
    .array(z.string().trim().min(1).max(MAX_TAG_LEN, t('profiles.validation.tagTooLong', { max: MAX_TAG_LEN })))
    .max(MAX_TAGS, t('profiles.validation.tooManyTags', { max: MAX_TAGS }));

/** Form shared by "new single profile" and "edit profile". `0` = none for groupId/proxyId; browserVersion '' = latest. */
export function profileFormSchema(t: TFunction) {
  return z.object({
    name: z
      .string()
      .trim()
      .min(1, t('profiles.validation.nameRequired'))
      .max(MAX_NAME_LEN, t('profiles.validation.nameTooLong', { max: MAX_NAME_LEN })),
    groupId: z.number().int().min(0),
    tags: tagsField(t),
    note: z.string().max(MAX_NOTE_LEN, t('profiles.validation.noteTooLong', { max: MAX_NOTE_LEN })),
    proxyId: z.number().int().min(0),
    proxyStr: proxyField(t),
    browserVersion: z.string(),
    enableWebrtc: z.boolean(),
  });
}
export type ProfileFormValues = z.infer<ReturnType<typeof profileFormSchema>>;

export const PROFILE_FORM_DEFAULTS: ProfileFormValues = {
  name: '',
  groupId: 0,
  tags: [],
  note: '',
  proxyId: 0,
  proxyStr: '',
  browserVersion: '',
  enableWebrtc: true,
};

/** Bulk-create form; `proxiesText` is one proxy per line, assigned round-robin. */
export function bulkFormSchema(t: TFunction) {
  return z.object({
    count: z.coerce
      .number({ invalid_type_error: t('profiles.validation.countRange', { max: MAX_BULK_COUNT }) })
      .int()
      .min(1, t('profiles.validation.countRange', { max: MAX_BULK_COUNT }))
      .max(MAX_BULK_COUNT, t('profiles.validation.countRange', { max: MAX_BULK_COUNT })),
    namePrefix: z
      .string()
      .trim()
      .min(1, t('profiles.validation.prefixRequired'))
      .max(MAX_NAME_LEN - 10, t('profiles.validation.nameTooLong', { max: MAX_NAME_LEN - 10 })),
    startIndex: z.coerce.number({ invalid_type_error: t('profiles.validation.startIndex') }).int().min(0, t('profiles.validation.startIndex')),
    groupId: z.number().int().min(0),
    tags: tagsField(t),
    proxiesText: z.string().refine((s) => splitLines(s).every(isValidProxyString), {
      message: t('profiles.validation.proxyListInvalid'),
    }),
    browserVersion: z.string(),
  });
}
export type BulkFormValues = z.infer<ReturnType<typeof bulkFormSchema>>;

export const BULK_FORM_DEFAULTS: BulkFormValues = {
  count: 10,
  namePrefix: 'Profile ',
  startIndex: 1,
  groupId: 0,
  tags: [],
  proxiesText: '',
  browserVersion: '',
};
