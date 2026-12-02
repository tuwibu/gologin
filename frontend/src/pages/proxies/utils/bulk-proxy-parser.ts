export type BulkProxyFormat =
  | 'host_port'
  | 'host_port_user_pass'
  | 'user_pass_at_host';

export const MAX_PROXY_LINES = 5000;

// Per-request batch size; large lists are sent as sequential chunks of this size.
export const BULK_PROXY_CHUNK_SIZE = 500;

export const BULK_PROXY_FORMATS: { value: BulkProxyFormat; label: string }[] = [
  { value: 'host_port', label: 'host:port' },
  { value: 'host_port_user_pass', label: 'host:port:user:pass' },
  { value: 'user_pass_at_host', label: 'user:pass@host:port' },
];

export type ParsedProxyData = {
  address: string;
  username?: string;
  password?: string;
  name?: string;
};

export type ParsedProxyRow = {
  lineNo: number;
  raw: string;
  status: 'valid' | 'malformed' | 'duplicate';
  data?: ParsedProxyData;
  reason?: string;
};

export type VerifyProxyResult = {
  total: number;
  valid: number;
  malformed: number[];
  duplicates: number[];
  emptyLines: number;
  rows: ParsedProxyRow[];
};

const HOST_PORT_REGEX = /^[A-Za-z0-9.\-_:]+$/;

function isValidHost(host: string): boolean {
  if (!host) return false;
  return /^[A-Za-z0-9.\-_]+$/.test(host);
}

function isValidPort(port: string): boolean {
  if (!port) return false;
  const n = Number(port);
  return Number.isInteger(n) && n > 0 && n <= 65535;
}

function extractNamePrefix(
  s: string,
): { name?: string; rest: string } | null {
  const pipeIdx = s.indexOf('|');
  const colonIdx = s.indexOf(':');
  if (pipeIdx <= 0) return { rest: s };
  if (colonIdx >= 0 && colonIdx < pipeIdx) return { rest: s };
  const name = s.slice(0, pipeIdx).trim();
  const rest = s.slice(pipeIdx + 1).trim();
  if (!name || name.length > 100 || !rest) return null;
  return { name, rest };
}

export function parseLine(
  line: string,
  format: BulkProxyFormat,
): ParsedProxyData | null {
  const trimmed = line.trim();
  if (!trimmed) return null;

  const prefix = extractNamePrefix(trimmed);
  if (!prefix) return null;
  const { name, rest: s } = prefix;

  if (format === 'user_pass_at_host') {
    const at = s.lastIndexOf('@');
    if (at < 0) return null;
    const cred = s.slice(0, at);
    const hp = s.slice(at + 1);
    const [user, pass] = cred.split(':');
    const [host, port] = hp.split(':');
    if (!user || pass === undefined) return null;
    if (!isValidHost(host) || !isValidPort(port)) return null;
    return { address: `${host}:${port}`, username: user, password: pass, name };
  }

  if (!HOST_PORT_REGEX.test(s)) return null;
  const parts = s.split(':');

  if (format === 'host_port') {
    if (parts.length !== 2) return null;
    const [host, port] = parts;
    if (!isValidHost(host) || !isValidPort(port)) return null;
    return { address: `${host}:${port}`, name };
  }

  if (format === 'host_port_user_pass') {
    if (parts.length !== 4) return null;
    const [host, port, user, pass] = parts;
    if (!isValidHost(host) || !isValidPort(port)) return null;
    if (!user || !pass) return null;
    return { address: `${host}:${port}`, username: user, password: pass, name };
  }

  return null;
}

export function autoDetectFormat(firstLine: string): BulkProxyFormat {
  const trimmed = firstLine.trim();
  const prefix = extractNamePrefix(trimmed);
  const s = prefix?.rest ?? trimmed;
  if (s.includes('@')) return 'user_pass_at_host';
  const parts = s.split(':');
  if (parts.length >= 4) return 'host_port_user_pass';
  return 'host_port';
}

export function verifyBulkProxies(
  text: string,
  format: BulkProxyFormat,
): VerifyProxyResult {
  const rawLines = text.split(/\r?\n/);

  if (rawLines.length > MAX_PROXY_LINES) {
    return {
      total: rawLines.length,
      valid: 0,
      malformed: [],
      duplicates: [],
      emptyLines: 0,
      rows: [],
    };
  }

  const rows: ParsedProxyRow[] = [];
  const malformed: number[] = [];
  const duplicates: number[] = [];
  const seenAddresses = new Set<string>();
  let emptyLines = 0;
  let valid = 0;
  let lineNo = 0;

  for (const raw of rawLines) {
    lineNo += 1;
    if (!raw.trim()) {
      emptyLines += 1;
      continue;
    }

    const data = parseLine(raw, format);
    if (!data) {
      rows.push({ lineNo, raw, status: 'malformed' });
      malformed.push(lineNo);
      continue;
    }

    if (seenAddresses.has(data.address)) {
      rows.push({
        lineNo,
        raw,
        status: 'duplicate',
        data,
        reason: `duplicate of ${data.address}`,
      });
      duplicates.push(lineNo);
      continue;
    }

    seenAddresses.add(data.address);
    rows.push({ lineNo, raw, status: 'valid', data });
    valid += 1;
  }

  return {
    total: rows.length,
    valid,
    malformed,
    duplicates,
    emptyLines,
    rows,
  };
}
