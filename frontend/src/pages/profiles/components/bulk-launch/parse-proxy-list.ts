import { isValidProxyString } from '../../schemas';

export interface ParsedProxyLine {
  line: number;
  raw: string;
}

export interface ParseProxyListResult {
  valid: string[];
  invalid: ParsedProxyLine[];
  totalNonEmpty: number;
}

export function parseProxyList(input: string): ParseProxyListResult {
  const valid: string[] = [];
  const invalid: ParsedProxyLine[] = [];
  let totalNonEmpty = 0;

  input.split(/\r?\n/).forEach((rawLine, idx) => {
    const line = rawLine.trim();
    if (!line) return;
    totalNonEmpty++;
    if (isValidProxyString(line)) {
      valid.push(line);
    } else {
      invalid.push({ line: idx + 1, raw: line });
    }
  });

  return { valid, invalid, totalNonEmpty };
}
