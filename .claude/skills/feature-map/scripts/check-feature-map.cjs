#!/usr/bin/env node
/**
 * check-feature-map.cjs — does every citation in the feature map point at something real?
 *
 * Usage:
 *   node .claude/skills/feature-map/scripts/check-feature-map.cjs [file-or-dir ...]
 *   (default: docs/feature-map.md, or every .md under docs/feature-map/ when the map is split)
 *
 * A citation is an inline-code span holding a repo-relative path with at least one "/":
 *   `src/orders/order-service.ts`            → the file must exist
 *   `src/orders/`                            → the directory must exist
 *   `src/orders/order-service.ts#Svc.cancel` → the file must exist and contain the word `cancel`
 * Fenced code blocks (commands in recipes) and spans with spaces, globs or <placeholders> are skipped.
 *
 * Exit codes: 0 = every citation resolves, 1 = at least one miss, 2 = no map found.
 * Proves a cited path/symbol exists, not that the map is complete or the row is right.
 */

'use strict';

const fs = require('fs');
const path = require('path');

const REPO = process.env.CK_REPO_ROOT || process.cwd();
const CITATION = /^[\w.@-]+(?:\/[\w.@()[\]-]+)*\/?(?:#[\w.$]+)?$/;

function mapFiles(args) {
  const targets = args.length ? args : ['docs/feature-map.md', 'docs/feature-map'];
  const out = [];
  for (const t of targets) {
    const abs = path.resolve(REPO, t);
    if (!fs.existsSync(abs)) continue;
    if (fs.statSync(abs).isDirectory()) {
      for (const f of fs.readdirSync(abs)) if (f.endsWith('.md')) out.push(path.join(abs, f));
    } else out.push(abs);
  }
  return out;
}

function citations(text) {
  const found = [];
  let fenced = false;
  text.split(/\r?\n/).forEach((line, i) => {
    if (/^\s*(```|~~~)/.test(line)) { fenced = !fenced; return; }
    if (fenced) return;
    for (const m of line.matchAll(/`([^`\n]+)`/g)) {
      const span = m[1].trim();
      if (!span.includes('/') || /[\s*<>{}]/.test(span) || /^[a-z]+:\/\//i.test(span)) continue;
      if (CITATION.test(span)) found.push({ span, line: i + 1 });
    }
  });
  return found;
}

function check(span) {
  const [rel, symbol] = span.split('#');
  const abs = path.resolve(REPO, rel);
  if (!fs.existsSync(abs)) return `path not found`;
  const isDir = fs.statSync(abs).isDirectory();
  if (rel.endsWith('/') && !isDir) return `not a directory`;
  if (!symbol) return null;
  if (isDir) return `symbol on a directory`;
  const name = symbol.split('.').pop().replace(/[$]/g, '\\$');
  const body = fs.readFileSync(abs, 'utf8');
  return new RegExp(`\\b${name}\\b`).test(body) ? null : `symbol "${symbol}" not in file`;
}

function main() {
  const files = mapFiles(process.argv.slice(2));
  if (!files.length) {
    console.error('no feature map found (docs/feature-map.md or docs/feature-map/)');
    return 2;
  }
  let total = 0;
  const misses = [];
  for (const f of files) {
    const rel = path.relative(REPO, f).replace(/\\/g, '/');
    for (const c of citations(fs.readFileSync(f, 'utf8'))) {
      total++;
      const why = check(c.span);
      if (why) misses.push(`${rel}:${c.line}  \`${c.span}\`  ${why}`);
    }
  }
  for (const m of misses) console.log(m);
  console.log(`citations=${total} ok=${total - misses.length} miss=${misses.length}`);
  return misses.length ? 1 : 0;
}

process.exit(main());
