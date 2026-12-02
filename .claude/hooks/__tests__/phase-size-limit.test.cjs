'use strict';

// A phase touching more than 8 code files is flagged for splitting at profile time;
// tests, docs and config do not count toward that limit, and the flag never fails the run.

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const PROFILE = path.join(__dirname, '..', 'plan-profile.cjs');

function phaseWith(paths) {
  const list = paths.map((p) => `- Modify: \`${p}\``).join('\n');
  return `---\nphase: 1\ntitle: "Sample"\n---\n\n# Phase 1\n\n## Related Code Files\n${list}\n\n## Todo\n- [ ] work\n`;
}

function profileOutput(paths) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'phase-size-'));
  try {
    fs.writeFileSync(path.join(dir, 'phase-01-sample.md'), phaseWith(paths));
    const res = spawnSync(process.execPath, [PROFILE, 'profile', dir], { encoding: 'utf8' });
    return { status: res.status, out: res.stdout };
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

const codeFiles = (n) => Array.from({ length: n }, (_, i) => `src/widgets/widget-${i}.ts`);

test('phase with 9 code files is flagged oversized but profiling still succeeds', () => {
  const { status, out } = profileOutput(codeFiles(9));
  assert.strictEqual(status, 0);
  assert.match(out, /oversized: 9 files > 8 — split/);
});

test('phase with 8 code files plus 3 test files is not flagged', () => {
  const tests = ['src/widgets/a.test.ts', 'src/widgets/b.spec.ts', 'src/__tests__/c.ts'];
  const { status, out } = profileOutput([...codeFiles(8), ...tests]);
  assert.strictEqual(status, 0);
  assert.doesNotMatch(out, /oversized/);
});

test('docs and config files do not count toward the limit', () => {
  const extras = ['README.md', 'docs/guide.md', 'package.json', 'tsconfig.json', 'vite.config.ts'];
  const { out } = profileOutput([...codeFiles(8), ...extras]);
  assert.doesNotMatch(out, /oversized/);
});
