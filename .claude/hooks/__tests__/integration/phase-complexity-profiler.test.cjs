'use strict';

/**
 * Integration: plan-profile.cjs (writer) ↔ phase-model-resolver.cjs (reader)
 * Run: node --test .claude/hooks/__tests__/integration/phase-complexity-profiler.test.cjs
 *
 * The unit tests drive both sides with synthetic strings. This exercises the real
 * files: the CLI is spawned as a child process, writes real frontmatter and a real
 * sidecar, and the resolver reads them back off disk.
 *
 * Everything runs in a temp fixture. The repo's own plans/ directory is never touched,
 * and a test asserts that.
 */

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const REPO = path.resolve(__dirname, '..', '..', '..', '..');
const CLI = path.join(REPO, '.claude', 'hooks', 'plan-profile.cjs');
const { resolvePhaseModel } = require('../../lib/phase-model-resolver.cjs');

/**
 * Fixtures are built from what the rubric actually measures, not from scary-looking paths.
 * A payments file is no longer expensive by itself — a phase is expensive when a revert
 * cannot undo it, when it spans repos, or when nothing would catch it being wrong.
 */
const EASY = ['src/util/format.ts', 'src/util/parse.ts'];
const EASY_TAIL = '\n## Test Spec\n\n- formats the string\n';
const RISKY = ['prisma/migrations/20260101_drop_legacy/migration.sql', 'src/db/schema.ts'];
const RISKY_TAIL = '\nRun `ALTER TABLE uploads DROP COLUMN legacy_config` and reconcile the race on the lock.\n';

function phaseBody(paths, tail = '') {
  return `## Related Code Files\n\nModify:\n${paths.map((p) => `- \`${p}\``).join('\n')}\n${tail}`;
}

function makePlan(phases) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ck-profile-it-'));
  for (const [name, paths] of Object.entries(phases)) {
    const tail = paths === RISKY ? RISKY_TAIL : paths === EASY ? EASY_TAIL : '';
    fs.writeFileSync(
      path.join(dir, name),
      `---\nphase: 1\ntitle: "T"\n---\n\n${phaseBody(paths, tail)}`
    );
  }
  return dir;
}

function profile(dir) {
  return execFileSync(process.execPath, [CLI, 'profile', dir], { encoding: 'utf8' });
}

function cleanup(dir) {
  fs.rmSync(dir, { recursive: true, force: true });
}

// --- writer produces what the reader expects ------------------------------

test('a graded plan resolves each phase without consulting any session', () => {
  const dir = makePlan({ 'phase-01-easy.md': EASY, 'phase-02-risky.md': RISKY });
  try {
    profile(dir);
    assert.equal(resolvePhaseModel(dir, 'phase-01-easy.md').model, 'sonnet');
    assert.equal(resolvePhaseModel(dir, 'phase-02-risky.md').model, 'opus');
  } finally {
    cleanup(dir);
  }
});

test('the sidecar and the phase frontmatter agree after profiling', () => {
  const dir = makePlan({ 'phase-01-easy.md': EASY });
  try {
    profile(dir);
    const sidecar = JSON.parse(fs.readFileSync(path.join(dir, '.plan-profile.json'), 'utf8'));
    const file = fs.readFileSync(path.join(dir, 'phase-01-easy.md'), 'utf8');
    assert.equal(sidecar.phases['phase-01-easy.md'].model, 'sonnet');
    assert.match(file, /^model: sonnet$/m);
    assert.ok(sidecar.phases['phase-01-easy.md'].bodyHash, 'sidecar records a body hash');
  } finally {
    cleanup(dir);
  }
});

// --- fail-safes on real files --------------------------------------------

test('an unprofiled plan resolves entirely to opus', () => {
  const dir = makePlan({ 'phase-01-easy.md': EASY });
  try {
    const r = resolvePhaseModel(dir, 'phase-01-easy.md');
    assert.equal(r.model, 'opus');
    assert.match(r.reason, /no-grade/);
  } finally {
    cleanup(dir);
  }
});

test('editing a phase body after profiling forces opus', () => {
  const dir = makePlan({ 'phase-01-easy.md': EASY });
  try {
    profile(dir);
    assert.equal(resolvePhaseModel(dir, 'phase-01-easy.md').model, 'sonnet');

    fs.appendFileSync(path.join(dir, 'phase-01-easy.md'), '\n- `src/auth/token.ts`\n');
    const r = resolvePhaseModel(dir, 'phase-01-easy.md');
    assert.equal(r.model, 'opus');
    assert.equal(r.stale, true);
  } finally {
    cleanup(dir);
  }
});

// --- the override contract ------------------------------------------------

test('a hand-edited model survives a re-profile and is what cook resolves', () => {
  const dir = makePlan({ 'phase-01-easy.md': EASY });
  const file = path.join(dir, 'phase-01-easy.md');
  try {
    profile(dir);
    fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace(/^model: sonnet$/m, 'model: opus'));

    profile(dir); // re-profile must not clobber the override
    assert.match(fs.readFileSync(file, 'utf8'), /^model: opus$/m);
    assert.equal(resolvePhaseModel(dir, 'phase-01-easy.md').model, 'opus');
  } finally {
    cleanup(dir);
  }
});

test('re-profiling an unchanged plan is idempotent', () => {
  const dir = makePlan({ 'phase-01-easy.md': EASY, 'phase-02-risky.md': RISKY });
  try {
    profile(dir);
    const first = fs.readFileSync(path.join(dir, 'phase-01-easy.md'), 'utf8');
    profile(dir);
    assert.equal(fs.readFileSync(path.join(dir, 'phase-01-easy.md'), 'utf8'), first);
  } finally {
    cleanup(dir);
  }
});

// --- skip paths never fail a plan ----------------------------------------

test('a plan directory with no phase files is skipped, not failed', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ck-profile-empty-'));
  try {
    assert.match(profile(dir), /no-phase-files/);
  } finally {
    cleanup(dir);
  }
});

// --- epic children ---------------------------------------------------------

/**
 * Both epic detail modes profile a child plan and then run `rollup`. Rollup fully
 * regenerates epic.md and epic-state.json, so the question this covers is whether it
 * also reaches down into child phase files and undoes the grade. It must not.
 */
test('a grade written into an epic child survives rollup', () => {
  const EPIC_CLI = path.join(REPO, '.claude', 'hooks', 'epic-state.cjs');
  const epicDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ck-profile-epic-'));
  const childDir = path.join(epicDir, 'plan-01-child');
  try {
    fs.mkdirSync(childDir);
    fs.writeFileSync(path.join(childDir, 'plan.md'), '---\ntitle: "Child"\nblockedBy: []\n---\n\n# Child\n');
    fs.writeFileSync(
      path.join(childDir, 'phase-01-risky.md'),
      `---\nphase: 1\ntitle: "T"\n---\n\n${phaseBody(RISKY)}`
    );

    execFileSync(process.execPath, [EPIC_CLI, 'init', epicDir], { encoding: 'utf8' });
    profile(childDir);
    // Whatever the rubric picked — the point is that rollup returns the same answer, not that
    // a particular tier won. Pinning the value here would fail the test every time the roster
    // moves, which says nothing about rollup.
    const before = resolvePhaseModel(childDir, 'phase-01-risky.md').model;
    assert.notEqual(before, null, 'the child must be graded before rollup can preserve it');

    execFileSync(process.execPath, [EPIC_CLI, 'rollup', epicDir], { encoding: 'utf8' });
    const after = resolvePhaseModel(childDir, 'phase-01-risky.md');
    assert.equal(after.model, before, 'rollup must not disturb child phase frontmatter');
    assert.equal(after.stale, false, 'rollup must not invalidate the profile');
  } finally {
    cleanup(epicDir);
  }
});

// --- the repo itself stays out of it -------------------------------------

test('profiling a fixture leaves the repo plans/ directory untouched', () => {
  const plansDir = path.join(REPO, 'plans');
  const before = fs.existsSync(plansDir) ? fs.readdirSync(plansDir).sort().join('|') : '';
  const dir = makePlan({ 'phase-01-easy.md': EASY });
  try {
    profile(dir);
    const after = fs.existsSync(plansDir) ? fs.readdirSync(plansDir).sort().join('|') : '';
    assert.equal(after, before, 'tests must never write into the repo plans/ tree');
  } finally {
    cleanup(dir);
  }
});
