'use strict';

/**
 * Tests for complexity-rules.cjs
 * Run: node --test .claude/hooks/lib/__tests__/complexity-rules.test.cjs
 *
 * These rules set the FLOOR a profiler agent may raise but never lower, so the
 * cases that matter most are the ones asserting a floor of `high`.
 */

const { test } = require('node:test');
const assert = require('node:assert');
const {
  gradeFromPhaseFile,
  mergeAgentGrade,
  modelForGrade,
  RISK_PATTERNS,
} = require('../complexity-rules.cjs');

/** Build a phase file with a Related Code Files section listing `paths`. */
function phase(paths, extra = '') {
  const list = paths.map((p) => `- \`${p}\``).join('\n');
  return `---\nphase: 1\ntitle: "T"\n---\n\n## Related Code Files\n\nModify:\n${list}\n${extra}\n`;
}

// --- risk triggers force `high` -------------------------------------------

test('risk: auth path forces high', () => {
  const r = gradeFromPhaseFile(phase(['src/auth/session.ts']));
  assert.equal(r.grade, 'high');
  assert.ok(r.hits.some((h) => h.startsWith('risk-trigger:auth')));
});

test('risk: payments path forces high', () => {
  assert.equal(gradeFromPhaseFile(phase(['src/payments/checkout.ts'])).grade, 'high');
});

test('risk: DB migration forces high', () => {
  assert.equal(gradeFromPhaseFile(phase(['db/migrations/003_add_col.sql'])).grade, 'high');
});

test('risk: CI or deploy config forces high', () => {
  assert.equal(gradeFromPhaseFile(phase(['.github/workflows/test.yml'])).grade, 'high');
});

test('risk: secrets path forces high', () => {
  assert.equal(gradeFromPhaseFile(phase(['src/secrets/vault-client.ts'])).grade, 'high');
});

test('risk: public API surface forces high', () => {
  assert.equal(gradeFromPhaseFile(phase(['src/api/users.ts'])).grade, 'high');
});

test('every declared risk pattern is exercised by a test above', () => {
  const covered = new Set(['auth', 'secrets', 'payments', 'db-migration', 'public-api', 'ci-deploy']);
  for (const p of RISK_PATTERNS) {
    assert.ok(covered.has(p.name), `pattern "${p.name}" has no test — add one or drop it`);
  }
});

// --- reuse verdict --------------------------------------------------------

test('reuse: EXTRACT-SHARED forces high even with one harmless file', () => {
  const content = phase(['src/util/tiny.ts'], '\n## Reuse strategy\n\n**EXTRACT-SHARED.** Hoist it.\n');
  const r = gradeFromPhaseFile(content);
  assert.equal(r.grade, 'high');
  assert.ok(r.hits.includes('reuse:EXTRACT-SHARED'));
});

test('reuse: other verdicts do not raise the floor', () => {
  const content = phase(['src/util/tiny.ts'], '\n## Reuse strategy\n\n**REUSE-AS-IS.** Import it.\n');
  assert.equal(gradeFromPhaseFile(content).grade, 'low');
});

// --- medium signals -------------------------------------------------------

test('medium: five or more files', () => {
  const r = gradeFromPhaseFile(phase(['a/x1.ts', 'a/x2.ts', 'a/x3.ts', 'a/x4.ts', 'a/x5.ts']));
  assert.equal(r.grade, 'medium');
  assert.ok(r.hits.some((h) => h.startsWith('files:')));
});

test('medium: two or more surfaces', () => {
  const r = gradeFromPhaseFile(phase(['web/app/page.tsx', 'server/svc/user.ts']));
  assert.equal(r.grade, 'medium');
  assert.ok(r.hits.some((h) => h.startsWith('surfaces:')));
});

test('low: few files on one surface', () => {
  assert.equal(gradeFromPhaseFile(phase(['src/util/a.ts', 'src/util/b.ts'])).grade, 'low');
});

// --- precedence and fail-safes -------------------------------------------

test('precedence: risk trigger beats the medium file-count rule', () => {
  const r = gradeFromPhaseFile(phase(['a/1.ts', 'a/2.ts', 'a/3.ts', 'a/4.ts', 'src/auth/x.ts']));
  assert.equal(r.grade, 'high', 'high must win, not medium');
});

test('fail-safe: no Related Code Files section grades high', () => {
  const r = gradeFromPhaseFile('---\nphase: 1\n---\n\n## Overview\n\nSomething.\n');
  assert.equal(r.grade, 'high');
  assert.ok(r.hits.includes('unknown:no-file-list'));
});

test('fail-safe: section present but empty grades high', () => {
  const r = gradeFromPhaseFile('---\nphase: 1\n---\n\n## Related Code Files\n\n(none yet)\n');
  assert.equal(r.grade, 'high');
});

test('fail-safe: empty input grades high', () => {
  assert.equal(gradeFromPhaseFile('').grade, 'high');
});

// --- section parsing ------------------------------------------------------

test('heading match is case-insensitive', () => {
  const lower = '---\nphase: 1\n---\n\n## Related code files\n\n- `src/util/a.ts`\n';
  assert.equal(gradeFromPhaseFile(lower).grade, 'low', 'lowercase heading must still be found');
});

test('paths outside the Related Code Files section are ignored', () => {
  const content = phase(['src/util/a.ts']) + '\n## Notes\n\nSee `src/payments/charge.ts` for context.\n';
  assert.equal(gradeFromPhaseFile(content).grade, 'low', 'a mention elsewhere is not a touched file');
});

// --- raise-only merge, enforced in code not by prompt ---------------------

const LOW = { grade: 'low', hits: [], files: ['src/util/a.ts'] };
const HIGH = { grade: 'high', hits: ['risk-trigger:auth'], files: ['src/auth/a.ts'] };

test('merge: agent may raise when it states a reason', () => {
  const r = mergeAgentGrade(LOW, 'high', 'spawns a shell with user input');
  assert.equal(r.grade, 'high');
  assert.equal(r.raisedBy, 'spawns a shell with user input');
  assert.ok(r.hits.includes('agent:spawns a shell with user input'));
});

test('merge: agent may NOT lower a rule-derived high', () => {
  const r = mergeAgentGrade(HIGH, 'low', 'looks easy to me');
  assert.equal(r.grade, 'high', 'the floor holds regardless of agent opinion');
  assert.equal(r.raisedBy, null);
});

test('merge: a raise without a reason is discarded', () => {
  assert.equal(mergeAgentGrade(LOW, 'high', '  ').grade, 'low');
  assert.equal(mergeAgentGrade(LOW, 'high', undefined).grade, 'low');
});

test('merge: unknown or absent agent grade leaves the floor untouched', () => {
  assert.equal(mergeAgentGrade(LOW, 'catastrophic', 'x').grade, 'low');
  assert.equal(mergeAgentGrade(LOW, undefined, undefined).grade, 'low');
});

test('merge: proposing the same grade is not a raise', () => {
  assert.equal(mergeAgentGrade(LOW, 'low', 'same').raisedBy, null);
});

// --- grade → model --------------------------------------------------------

test('model: each grade buys its own tier', () => {
  assert.equal(modelForGrade('high'), 'fable');
  assert.equal(modelForGrade('medium'), 'opus');
  assert.equal(modelForGrade('low'), 'sonnet');
});

test('model: an unknown grade buys the cheapest tier', () => {
  // Unreachable from gradeFromPhaseFile, which only ever returns the three grades.
  // Pinned so a future caller passing junk degrades predictably rather than crashing.
  assert.equal(modelForGrade('nonsense'), 'sonnet');
  assert.equal(modelForGrade(undefined), 'sonnet');
});
