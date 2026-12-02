'use strict';

/**
 * Integration: plan-profile.cjs `digest` — the read-back surface behind `/plan explain`.
 * Run: node --test .claude/hooks/__tests__/integration/plan-profile-digest.test.cjs
 *
 * Three properties matter more than the exact layout:
 *
 *   1. It never writes. A reader who runs it on a plan mid-cook must not change the plan's
 *      grades, its sidecar, or its mtimes.
 *   2. An unprofiled phase says so. `opus/high` there is cook's fail-safe, and a digest that
 *      printed it silently would read as a decision somebody made.
 *   3. A phase edited after scoring says so. The score describes the older body, and the
 *      whole point of reading a plan back is to catch exactly that.
 *
 * Everything runs in a temp fixture.
 */

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const REPO = path.resolve(__dirname, '..', '..', '..', '..');
const CLI = path.join(REPO, '.claude', 'hooks', 'plan-profile.cjs');

const PHASE = 'phase-01-target.md';

function phaseFile(frontmatter, body) {
  const fm = Object.entries(frontmatter)
    .map(([k, v]) => `${k}: ${v}`)
    .join('\n');
  return `---\n${fm}\n---\n\n${body}`;
}

function makePlan(files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ck-digest-it-'));
  for (const [name, content] of Object.entries(files)) {
    fs.writeFileSync(path.join(dir, name), content);
  }
  return dir;
}

function digest(dir) {
  return execFileSync(process.execPath, [CLI, 'digest', dir], { encoding: 'utf8' });
}

function profile(dir) {
  return execFileSync(process.execPath, [CLI, 'profile', dir], { encoding: 'utf8' });
}

/** Snapshot every file's content + mtime so a write of any kind is detectable. */
function snapshot(dir) {
  const out = {};
  for (const f of fs.readdirSync(dir)) {
    const abs = path.join(dir, f);
    out[f] = { content: fs.readFileSync(abs, 'utf8'), mtimeMs: fs.statSync(abs).mtimeMs };
  }
  return out;
}

const SIMPLE_BODY =
  '# Phase 01\n\n## Overview\n\nRename the formatter helpers.\n\n' +
  '## Related Code Files\n\nModify:\n- `src/util/format.ts`\n\n## Test Spec\n\n- formats the string\n';

test('digest is read-only — nothing in the plan dir changes', () => {
  const dir = makePlan({ [PHASE]: phaseFile({ phase: 1, title: '"Target"' }, SIMPLE_BODY) });
  profile(dir);

  const before = snapshot(dir);
  digest(dir);
  const after = snapshot(dir);

  assert.deepStrictEqual(after, before, 'digest must not write to any file in the plan dir');
});

test('an unprofiled phase is flagged as cook fail-safe, not as a grade', () => {
  const dir = makePlan({ [PHASE]: phaseFile({ phase: 1, title: '"Target"' }, SIMPLE_BODY) });

  const out = digest(dir);

  assert.match(out, /chưa profile/, 'must say the phase was never graded');
  assert.match(out, /opus\/high/, 'must still print the model cook would fall back to');
  assert.match(out, /chưa chạy profile/, 'header must say the plan has no sidecar');
});

test('a profiled phase prints its model, effort, score and dimension breakdown', () => {
  const dir = makePlan({
    [PHASE]: phaseFile({ phase: 1, title: '"Target"', status: 'pending', effort: '"3h"' }, SIMPLE_BODY),
  });
  profile(dir);

  const out = digest(dir);

  assert.match(out, /01 {2}phase-01-target\.md — Target/);
  assert.match(out, /thời gian 3h/, 'the time estimate comes from frontmatter `effort`');
  assert.match(out, /status pending/);
  assert.match(out, /model (haiku|sonnet|opus|fable)\/(low|medium|high)/);
  assert.match(out, /chiều A\d B\d C\d D\d E\d F\d G-?\d/, 'breakdown A–G must be printed');
  assert.match(out, /làm gì Rename the formatter helpers\./, 'Overview grounds the narration');
  assert.doesNotMatch(out, /chưa profile/, 'a graded phase must not be flagged as fail-safe');
});

test('a phase edited after scoring is flagged as stale', () => {
  const dir = makePlan({ [PHASE]: phaseFile({ phase: 1, title: '"Target"' }, SIMPLE_BODY) });
  profile(dir);

  const abs = path.join(dir, PHASE);
  fs.writeFileSync(abs, `${fs.readFileSync(abs, 'utf8')}\n## Risk Assessment\n\nAdded later.\n`);

  assert.match(digest(dir), /đã sửa sau lần chấm điểm/, 'a changed body must invalidate the score');
});

test('a missing verification block is surfaced when F requires one', () => {
  // `test-strategy: none` plus no `## Test Spec` is what drives F up.
  const body =
    '# Phase 01\n\n## Overview\n\nWrite the migration.\n\n' +
    '## Related Code Files\n\nModify:\n- `prisma/migrations/20260101_drop/migration.sql`\n';
  const dir = makePlan({
    [PHASE]: phaseFile({ phase: 1, title: '"Target"', 'test-strategy': 'none' }, body),
  });
  profile(dir);

  const out = digest(dir);
  assert.match(out, /kiểm {2}(THIẾU — F=\d|none possible|không khai báo)/);
});

test('a declared verification command is printed verbatim', () => {
  const body = `${SIMPLE_BODY}\n## Verification\n\n\`\`\`bash\nnode scripts/check.cjs\n\`\`\`\n\nFails when: a citation is wrong.\n`;
  const dir = makePlan({ [PHASE]: phaseFile({ phase: 1, title: '"Target"' }, body) });
  profile(dir);

  assert.match(digest(dir), /kiểm {2}node scripts\/check\.cjs/);
});

test('a directory with no phase files reports no-phase-files', () => {
  const dir = makePlan({ 'plan.md': '# Plan\n' });
  assert.strictEqual(digest(dir).trim(), 'no-phase-files');
});

test('a phase without frontmatter falls back to its filename and prints nothing invented', () => {
  const dir = makePlan({ [PHASE]: '# Phase 01\n\n## Overview\n\nNo frontmatter here.\n' });

  const out = digest(dir);
  assert.match(out, /phase-01-target\.md — phase-01-target/, 'filename stands in for a missing title');
  assert.match(out, /status — · priority — · thời gian — · phụ thuộc —/, 'absent fields print as —');
});

test('the model tally counts every phase', () => {
  const dir = makePlan({
    'phase-01-a.md': phaseFile({ phase: 1, title: '"A"' }, SIMPLE_BODY),
    'phase-02-b.md': phaseFile({ phase: 2, title: '"B"' }, SIMPLE_BODY),
  });
  profile(dir);

  const out = digest(dir);
  assert.match(out, /2 phase/);
  const tallied = [...out.matchAll(/(haiku|sonnet|opus|fable)\/(low|medium|high)×(\d+)/g)].reduce(
    (n, m) => n + Number(m[3]),
    0
  );
  assert.strictEqual(tallied, 2, 'every phase must appear in the tally exactly once');
});
