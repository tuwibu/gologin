'use strict';

/**
 * Tests for phase-rubric.cjs + phase-rubric-signals.cjs
 * Run: node --test .claude/hooks/lib/__tests__/phase-rubric.test.cjs
 *
 * The rubric exists to stop two specific failures, and most of these tests defend one or
 * the other:
 *
 *   - a high score quietly buying Fable, when Fable is a side branch for needle-hunting
 *     work rather than a top tier
 *   - a tightly constrained phase scoring high because its subject matter sounds alarming
 */

const { test } = require('node:test');
const assert = require('node:assert');
const { scorePhase, modelForScore, MODES } = require('../phase-rubric.cjs');
const { scoreA, scoreCFloor, scoreD, scoreF } = require('../phase-rubric-signals.cjs');

function phase(body, frontmatter = '') {
  return `---\nphase: 1\ntitle: "T"\n${frontmatter}\n---\n\n${body}`;
}

function withFiles(paths, extra = '') {
  return phase(`## Related Code Files\n\n${paths.map((p) => `- Modify: \`${p}\``).join('\n')}\n\n${extra}`);
}

// --- dimension A: can a revert undo this ---------------------------------

test('A: DROP COLUMN is one-way', () => {
  const r = scoreA(withFiles(['prisma/schema.prisma'], 'Run `ALTER TABLE x DROP COLUMN y`.'));
  assert.equal(r.score, 3);
  assert.match(r.evidence, /drop-column/);
});

test('A: a declared deletion is one-way even when worded mildly', () => {
  const r = scoreA(phase('## Related Code Files\n\n- Delete: `src/old/legacy.ts`\n'));
  assert.equal(r.score, 3);
});

test('A: backfilling production data cannot be reverted with code', () => {
  const r = scoreA(withFiles(['scripts/backfill-config.ts'], 'Backfill existing rows.'));
  assert.equal(r.score, 2);
});

test('A: a migration counts even when the file list calls it a Create', () => {
  // Adding a unique index is "additive" until it fails on rows that already violate it,
  // and the half-applied state is not somewhere a revert reaches.
  const content = phase(
    '## Related Code Files\n\n- Create: `prisma/migrations/20260727_one_inflight/migration.sql`\n'
  );
  const r = scoreA(content);
  assert.equal(r.score, 2);
  assert.match(r.evidence, /production-migration/);
});

test('A: additive-only work reverts cleanly', () => {
  const r = scoreA(withFiles(['src/dto/new.dto.ts'], 'Purely additive — only adds a field.'));
  assert.equal(r.score, 0);
});

// --- dimension C: floor from structure, value from the agent ---------------

test('C floor: a phase editing a worker or queue is concurrent by construction', () => {
  assert.equal(scoreCFloor(withFiles(['src/workers/upload.worker.ts'])).score, 2);
  assert.equal(scoreCFloor(withFiles(['src/queue/dispatch.ts'])).score, 2);
  assert.equal(scoreCFloor(withFiles(['src/lib/advisory-lock.ts'])).score, 2);
});

test('C floor: prose alone no longer scores anything', () => {
  // The regex this replaced scored 3 here. It also scored 3 on a line denying the race.
  const r = scoreCFloor(withFiles(['src/util/format.ts'], 'Guard against a race condition.'));
  assert.equal(r.score, 0);
  assert.match(r.evidence, /no-structural-signal/);
});

test('C floor: the sentence that broke the old scorer now scores zero', () => {
  const denial = withFiles(
    ['src/modules/share-links/share-links.service.ts'],
    'Đây **không phải race** — query sai phạm vi, tái hiện 100% không cần đồng thời.'
  );
  assert.equal(scoreCFloor(denial).score, 0);
});

test('C floor: a config key named cooldown_minutes is not coordination', () => {
  const cfg = withFiles(['src/dto/config.dto.ts'], 'Keys carried: `limit`, `cooldown_minutes`, `sleep_shift`.');
  assert.equal(scoreCFloor(cfg).score, 0);
});

test('C: the agent may raise above the floor but never below it', () => {
  const worker = withFiles(['src/workers/upload.worker.ts'], '## Test Spec\n\n- x\n');
  assert.equal(scorePhase(worker, { C: 3 }).breakdown.C, 3, 'agent raises');
  assert.equal(scorePhase(worker, { C: 0 }).breakdown.C, 2, 'floor holds against a low agent score');
});

test('C: with no agent pass, only the floor survives', () => {
  const prose = withFiles(['src/util/a.ts'], 'A race condition on the unique index and a deadlock.');
  assert.equal(scorePhase(prose, null).breakdown.C, 0);
});

// --- dimension D: blast radius --------------------------------------------

test('D: two repositories is the widest radius', () => {
  const r = scoreD(withFiles(['multisource-api/src/a.ts', 'multiprofile-v2-api/src/b.ts']));
  assert.equal(r.score, 3);
});

test('D: a contract leaving the process is as wide as two repos', () => {
  const r = scoreD(withFiles(['src/dto/x.ts'], 'Shape consumed by the Go fleet and third-party tools.'));
  assert.equal(r.score, 3);
});

test('D: a missing file list is treated as maximum radius, not minimum', () => {
  assert.equal(scoreD(phase('No file list here.')).score, 3);
});

// --- dimension F: how quietly can this be wrong ---------------------------

test('F: no test strategy is the worst case on its own', () => {
  const r = scoreF(phase('body', 'test-strategy: none'));
  assert.equal(r.score, 3);
});

test('F: a written Test Spec is the net that scores zero', () => {
  const r = scoreF(phase('## Test Spec\n\n- asserts the thing\n'));
  assert.equal(r.score, 0);
});

test('F: a spec plus a silent fallback path still leaks', () => {
  const r = scoreF(phase('## Test Spec\n\n- asserts\n\n## Notes\n\nDual-write with a fallback.'));
  assert.equal(r.score, 1);
});

// --- a documentation phase describes danger without being dangerous -------

const DOCS = ['docs/third-party/multisource.md', 'docs/codebase-summary.md'];
const DOCS_PROSE =
  '\nDocument the race condition on the unique index, the advisory lock ordering, and the\n' +
  'envelope contract consumed by the Go fleet and third-party tools.\n';

test('a docs-only phase floors at no concurrency, however much it describes', () => {
  // Observed live: a phase whose file list was two .md files scored C=3 because the prose
  // it had to write mentioned races. Writing about a race is not working on one.
  const r = scoreCFloor(withFiles(DOCS, DOCS_PROSE));
  assert.equal(r.score, 0);
  assert.match(r.evidence, /documentation-only/);
});

test('a docs-only phase has no cross-repo blast radius', () => {
  const r = scoreD(withFiles(DOCS, DOCS_PROSE));
  assert.equal(r.score, 1, 'a stale doc misleads a reader; it does not break a caller');
  assert.match(r.evidence, /documentation-only/);
});

test('a phase mixing docs with code keeps its real signals', () => {
  const mixed = withFiles(['docs/api.md', 'src/workers/upload.worker.ts'], DOCS_PROSE);
  assert.equal(scoreCFloor(mixed).score, 2, 'one worker file and the phase is doing the work again');
  assert.equal(scoreD(mixed).score, 3, 'the external-contract signal applies again too');
});

test('a docs phase with no tests still clears the cheapest tier', () => {
  // The remaining cost is real: summarising thirteen phases wrongly is a quiet failure.
  const content = phase(
    `## Related Code Files\n\n${DOCS.map((p) => `- Modify: \`${p}\``).join('\n')}\n${DOCS_PROSE}`,
    'test-strategy: none'
  );
  const r = scorePhase(content, { B: 2, E: 1, G: 0 });
  assert.equal(r.score, 8, 'matches the score the source rubric assigned this phase by hand');
  assert.deepEqual([r.model, r.reasoningEffort], ['opus', 'medium']);
});

test('a visual audit that writes only markdown still runs on opus', () => {
  // Reading reference images precisely is the whole job; its file list alone looks like docs.
  const body = `## Related Code Files\n\n- Create: \`plans/x/visual-diff-inventory.md\`\n`;
  const audit = scorePhase(phase(body, 'visual-review: true'), { B: 0, E: 0, G: 0 });
  assert.equal(audit.model, 'opus');
  assert.ok(audit.gates.includes('visual-review:min-opus'));
  const plainDocs = scorePhase(phase(body), { B: 0, E: 0, G: 0 });
  assert.notEqual(plainDocs.model, 'opus', 'without the flag the same phase stays cheap');
});

// --- the ladder -----------------------------------------------------------

test('the ladder climbs by model, because it cannot climb by effort', () => {
  // `reasoningEffort` is recorded but never passed at spawn — the Agent tool has no effort
  // parameter — so opus/high and opus/medium are the same spawn. The rung above opus has to
  // be a different model or it is not a rung.
  assert.deepEqual(pick(modelForScore(1)), ['haiku', 'low']);
  assert.deepEqual(pick(modelForScore(2)), ['sonnet', 'medium']);
  assert.deepEqual(pick(modelForScore(5)), ['sonnet', 'medium'], 'ordinary work stays on sonnet');
  assert.deepEqual(pick(modelForScore(6)), ['sonnet', 'medium'], 'F=2 is the norm, so 6 is still ordinary');
  assert.deepEqual(pick(modelForScore(7)), ['opus', 'medium']);
  assert.deepEqual(pick(modelForScore(10)), ['opus', 'high']);
  assert.deepEqual(pick(modelForScore(13, { C: 2 })), ['fable', 'high']);
});

test('a high score alone never reaches fable', () => {
  // 20 points, but nothing about it is needle-hunting. This is the half of the gate that
  // survived lowering the score bar, and it is now the only thing keeping fable exceptional.
  assert.deepEqual(pick(modelForScore(20, { C: 0 })), ['opus', 'high']);
  assert.deepEqual(pick(modelForScore(20, { C: 1 })), ['opus', 'high']);
});

test('fable is reserved for near-maximal, needle-hunting work', () => {
  assert.deepEqual(pick(modelForScore(13, { C: 2 })), ['fable', 'high'], 'extreme score plus concurrency');
  assert.deepEqual(pick(modelForScore(12, { C: 3 })), ['opus', 'high'], 'hard but not extreme stays on opus');
});

test('economy reads the same rubric one notch cheaper', () => {
  assert.equal(modelForScore(8, { mode: 'economy' }).model, 'sonnet');
  assert.equal(modelForScore(2, { mode: 'economy' }).model, 'haiku', 'economy keeps haiku one point longer');
  assert.equal(modelForScore(8).model, 'opus', 'balanced spends more at the same score');
  assert.equal(modelForScore(14, { C: 3, mode: 'economy' }).model, 'opus', 'fable bar is higher');
  assert.equal(modelForScore(15, { C: 3, mode: 'economy' }).model, 'fable');
  assert.equal(modelForScore(13, { C: 3 }).model, 'fable', 'balanced reaches fable sooner');
});

test('security-sensitive work is refused fable, not merely discouraged', () => {
  // Fable routes cyber-adjacent work to an older model, so paying its rate buys a downgrade.
  const r = modelForScore(20, { C: 3, securitySensitive: true });
  assert.deepEqual(pick(r), ['opus', 'high']);
  assert.match(r.why, /declined-security-sensitive/);
});

function pick(r) {
  return [r.model, r.reasoningEffort];
}

// --- whole-phase scoring --------------------------------------------------

test('a locked-down phase scores low despite an alarming subject', () => {
  const content = withFiles(
    ['src/payments/charge.ts'],
    '## Test Spec\n\n- snapshot locked\n'
  );
  // G = -3: an absolute constraint with a snapshot behind it.
  const r = scorePhase(content, { B: 0, E: 0, G: -3 });
  assert.ok(r.score <= 3, `expected a low score, got ${r.score}`);
  assert.equal(r.model, 'sonnet');
});

test('agent dimensions are clamped, so junk cannot inflate a score', () => {
  const content = withFiles(['src/a.ts'], '## Test Spec\n\n- x\n');
  const r = scorePhase(content, { B: 99, E: -50, G: 42 });
  assert.equal(r.breakdown.B, 3);
  assert.equal(r.breakdown.E, 0);
  assert.equal(r.breakdown.G, 0, 'G may only ever subtract');
});

test('a missing agent pass scores its dimensions zero rather than guessing', () => {
  const content = withFiles(['src/a.ts'], '## Test Spec\n\n- x\n');
  const r = scorePhase(content, null);
  assert.deepEqual([r.breakdown.B, r.breakdown.E, r.breakdown.G], [0, 0, 0]);
});

test('a blocking assumption stops the phase instead of buying a bigger model', () => {
  const r = scorePhase(withFiles(['src/a.ts']), { B: 3 });
  assert.equal(r.model, null, 'no model runs until the assumption is verified');
  assert.ok(r.gates.includes('blocked:unverified-assumption'));
});

test('an irreversible phase is raised and flagged for a human', () => {
  const content = withFiles(['prisma/migrations/x/migration.sql'], 'DROP COLUMN legacy_config.');
  const r = scorePhase(content, { B: 0, E: 0, G: -3 });
  assert.equal(r.reasoningEffort, 'high');
  assert.ok(r.gates.includes('irreversible:human-review'));
});

test('a phase with no tests never lands on the cheapest model', () => {
  const content = phase('## Related Code Files\n\n- Modify: `src/a.ts`\n', 'test-strategy: none');
  const r = scorePhase(content, { B: 0, E: 0, G: -3 });
  assert.notEqual(r.model, 'sonnet');
});

test('complexity stays in the old vocabulary so existing readers keep working', () => {
  assert.equal(scorePhase(withFiles(['src/a.ts'], '## Test Spec\n\n- x\n'), { G: -3 }).complexity, 'low');
  assert.equal(scorePhase(withFiles(['prisma/migrations/x/migration.sql'], 'DROP TABLE t.')).complexity, 'high');
});

test('both modes are declared and economy is the cheaper of the two', () => {
  assert.ok(MODES.balanced.sonnetMax < MODES.economy.sonnetMax);
  assert.ok(MODES.balanced.fableMin < MODES.economy.fableMin);
});
