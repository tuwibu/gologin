#!/usr/bin/env node
/**
 * check-doc-citations.cjs — do a document's `file:line` citations point at lines that exist?
 *
 * Usage:
 *   node .claude/hooks/check-doc-citations.cjs <file-or-dir-or-glob>...
 *   node .claude/hooks/check-doc-citations.cjs plans/<plan>/output-*.md
 *
 * Exit codes:
 *   0 = every citation resolves
 *   1 = at least one names a file that does not exist, or a line past the end of one
 *   2 = usage error (no paths given, or none matched)
 *
 * This is the worked example behind `## Verification`. A phase that writes analysis produces
 * exactly the kind of output nothing else in the pipeline checks: it compiles trivially, has
 * no tests, and reads authoritative whether or not it is true. Citations are the part of it
 * that can be checked by machine, so they are the part that gets checked.
 *
 * What it proves is narrow, and worth stating plainly: that a cited line exists. It cannot
 * tell you the line says what the document claims. A document that passes this can still be
 * wrong — it just cannot be wrong by pointing at nothing.
 */

'use strict';

const fs = require('fs');
const path = require('path');

const CITATION = /([\w./-]+\.(?:cjs|js|ts|tsx|mjs|json|md|py|go|sql))[:#]L?(\d+)(?:\s*[-–]\s*L?(\d+))?/g;
const REPO = process.env.CK_REPO_ROOT || process.cwd();

const SKIP_DIR = /^(node_modules|\.git|dist|build|\.next|coverage|__pycache__)$/;

/** Basename → first matching absolute path, built once, lazily. */
let basenameIndex = null;
function indexRepo() {
  if (basenameIndex) return basenameIndex;
  basenameIndex = new Map();
  const walk = (dir, depth) => {
    if (depth > 8) return;
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      if (e.isDirectory()) {
        if (!SKIP_DIR.test(e.name)) walk(path.join(dir, e.name), depth + 1);
      } else if (!basenameIndex.has(e.name)) {
        basenameIndex.set(e.name, path.join(dir, e.name));
      }
    }
  };
  walk(REPO, 0);
  return basenameIndex;
}

/**
 * Where a cited path might live. Citations are written relative to whatever felt natural at
 * the time, and a bare basename is common.
 *
 * The fallback to a repo-wide basename lookup exists because the first version of this
 * reported two unresolved citations on a document whose citations were all correct — the file
 * was real, it just sat in a `__tests__/` directory the base list did not name. A checker that
 * cries wolf gets ignored, which costs more than the check was worth.
 */
function resolveCited(rel) {
  const bases = ['', '.claude', '.claude/hooks', '.claude/hooks/lib', 'src'];
  for (const b of bases) {
    const p = path.join(REPO, b, rel);
    if (fs.existsSync(p) && fs.statSync(p).isFile()) return p;
  }
  // Only for a bare basename — a citation carrying a directory said where it meant.
  if (!rel.includes('/')) return indexRepo().get(rel) || null;
  return null;
}

/** Expand a path, a directory of markdown, or a single-level `*` pattern. */
function expand(arg) {
  if (arg.includes('*')) {
    const dir = path.dirname(arg);
    const re = new RegExp('^' + path.basename(arg).replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*') + '$');
    try {
      return fs.readdirSync(dir).filter((f) => re.test(f)).map((f) => path.join(dir, f));
    } catch {
      return [];
    }
  }
  if (fs.existsSync(arg) && fs.statSync(arg).isDirectory()) {
    return fs.readdirSync(arg).filter((f) => f.endsWith('.md')).map((f) => path.join(arg, f));
  }
  return fs.existsSync(arg) ? [arg] : [];
}

function main() {
  const args = process.argv.slice(2);
  if (args.length === 0) {
    process.stderr.write('usage: check-doc-citations.cjs <file-or-dir-or-glob>...\n');
    return 2;
  }

  const files = [...new Set(args.flatMap(expand))];
  if (files.length === 0) {
    process.stderr.write(`[check-doc-citations] nothing matched: ${args.join(' ')}\n`);
    return 2;
  }

  const lineCount = new Map();
  let total = 0;
  let bad = 0;

  for (const file of files) {
    const text = fs.readFileSync(file, 'utf8');
    const problems = [];
    let n = 0;

    for (const m of text.matchAll(CITATION)) {
      n++;
      total++;
      const rel = m[1];
      if (!lineCount.has(rel)) {
        const abs = resolveCited(rel);
        lineCount.set(rel, abs ? fs.readFileSync(abs, 'utf8').split('\n').length : null);
      }
      const lines = lineCount.get(rel);
      if (lines === null) {
        problems.push(`${rel} — no such file`);
      } else if (parseInt(m[3] || m[2], 10) > lines) {
        problems.push(`${m[0]} — ${rel} has ${lines} lines`);
      }
    }

    bad += problems.length;
    process.stdout.write(`${path.basename(file)}: ${n} citations, ${problems.length} unresolved\n`);
    [...new Set(problems)].forEach((p) => process.stdout.write(`  ! ${p}\n`));
  }

  process.stdout.write(
    bad === 0
      ? `All ${total} citations resolve.\n`
      : `${bad} of ${total} citations do not resolve.\n`
  );
  return bad === 0 ? 0 : 1;
}

if (require.main === module) {
  try {
    process.exit(main());
  } catch (e) {
    process.stderr.write(`[check-doc-citations] ${e && e.message ? e.message : e}\n`);
    process.exit(2);
  }
}

module.exports = { resolveCited, expand };
