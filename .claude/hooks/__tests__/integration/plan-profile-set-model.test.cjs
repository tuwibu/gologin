'use strict';

/**
 * Integration: plan-profile.cjs `set-model` ↔ phase-model-resolver.cjs
 * Run: node --test .claude/hooks/__tests__/integration/plan-profile-set-model.test.cjs
 *
 * `set-model` is the write path behind the plan-time model ballot. Two properties matter
 * more than the happy path:
 *
 *   1. A rejected model must leave the phase file byte-identical. A partially applied
 *      override is worse than none — cook would read a value it cannot resolve.
 *   2. A user's pick must survive a later re-profile, including one triggered by a phase
 *      body edit from /plan validate. Without that, the ballot is decoration.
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
const { resolvePhaseModel } = require('../../lib/phase-model-resolver.cjs');

const EASY = ['src/util/format.ts', 'src/util/parse.ts'];
const EASY_TAIL = '\n## Test Spec\n\n- formats the string\n';
// Expensive because a revert cannot undo it, not because of what the directory is called.
const RISKY = ['prisma/migrations/20260101_drop_legacy/migration.sql'];
const RISKY_TAIL = '\nRun `DROP COLUMN legacy_config` after reconciling the lock race.\n';
const PHASE = 'phase-01-target.md';

function phaseBody(paths, extra = '') {
  return `## Related Code Files\n\nModify:\n${paths.map((p) => `- \`${p}\``).join('\n')}\n${extra}`;
}

function makePlan(phases) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ck-setmodel-it-'));
  for (const [name, paths] of Object.entries(phases)) {
    const tail = paths === RISKY ? RISKY_TAIL : paths === EASY ? EASY_TAIL : '';
    fs.writeFileSync(path.join(dir, name), `---\nphase: 1\ntitle: "T"\n---\n\n${phaseBody(paths, tail)}`);
  }
  return dir;
}

/** A profiled plan is the precondition for set-model — the sidecar must already exist. */
function makeProfiledPlan(phases) {
  const dir = makePlan(phases);
  execFileSync(process.execPath, [CLI, 'profile', dir], { encoding: 'utf8' });
  return dir;
}

function setModel(dir, phase, model) {
  return execFileSync(process.execPath, [CLI, 'set-model', dir, phase, model], {
    encoding: 'utf8',
    stdio: 'pipe',
  });
}

/** Run set-model expecting failure; returns { status, stderr }. */
function setModelExpectingFailure(dir, phase, model) {
  try {
    setModel(dir, phase, model);
    return { status: 0, stderr: '' };
  } catch (err) {
    return { status: err.status, stderr: String(err.stderr || '') };
  }
}

function sidecar(dir) {
  return JSON.parse(fs.readFileSync(path.join(dir, '.plan-profile.json'), 'utf8'));
}

function cleanup(dir) {
  fs.rmSync(dir, { recursive: true, force: true });
}

// --- happy path -----------------------------------------------------------

test('set-model writes the override and the resolver reads it back', () => {
  const dir = makeProfiledPlan({ [PHASE]: EASY });
  try {
    const before = sidecar(dir).phases[PHASE].bodyHash;

    setModel(dir, PHASE, 'fable');

    const content = fs.readFileSync(path.join(dir, PHASE), 'utf8');
    assert.match(content, /^model: fable$/m);
    assert.match(content, /^modelReason: "user-pick"$/m);

    const entry = sidecar(dir).phases[PHASE];
    assert.equal(entry.model, 'fable', 'sidecar must report what the file says');
    assert.equal(entry.reason, 'user-pick');
    assert.equal(entry.bodyHash, before, 'a frontmatter edit is not a content change');

    const r = resolvePhaseModel(dir, PHASE);
    assert.equal(r.model, 'fable');
    assert.equal(r.stale, false, 'an override must not read as stale to cook');
  } finally {
    cleanup(dir);
  }
});

test('every model in the roster is accepted', () => {
  for (const model of ['haiku', 'sonnet', 'opus', 'fable']) {
    const dir = makeProfiledPlan({ [PHASE]: EASY });
    try {
      setModel(dir, PHASE, model);
      assert.equal(resolvePhaseModel(dir, PHASE).model, model);
    } finally {
      cleanup(dir);
    }
  }
});

// --- rejection leaves nothing behind --------------------------------------

test('opus-4.8 is rejected and the phase file is untouched', () => {
  const dir = makeProfiledPlan({ [PHASE]: EASY });
  try {
    const before = fs.readFileSync(path.join(dir, PHASE), 'utf8');

    const { status, stderr } = setModelExpectingFailure(dir, PHASE, 'opus-4.8');
    assert.notEqual(status, 0, 'an unknown model must exit non-zero');
    assert.match(stderr, /sonnet/, 'the error must name the roster so the caller can correct it');
    assert.doesNotMatch(stderr, /^opus-4\.8$/m, 'a pinned version must never be presented as an option');

    assert.equal(fs.readFileSync(path.join(dir, PHASE), 'utf8'), before);
  } finally {
    cleanup(dir);
  }
});

test('an unknown or mis-cased model is rejected rather than coerced', () => {
  const dir = makeProfiledPlan({ [PHASE]: EASY });
  try {
    for (const bad of ['gpt-4', 'Opus', '']) {
      const before = fs.readFileSync(path.join(dir, PHASE), 'utf8');
      const { status } = setModelExpectingFailure(dir, PHASE, bad);
      assert.notEqual(status, 0, `"${bad}" must be rejected`);
      assert.equal(fs.readFileSync(path.join(dir, PHASE), 'utf8'), before);
    }
  } finally {
    cleanup(dir);
  }
});

// --- error paths write nothing --------------------------------------------

test('a missing plan dir fails cleanly', () => {
  const { status, stderr } = setModelExpectingFailure(
    path.join(os.tmpdir(), 'ck-setmodel-does-not-exist'),
    PHASE,
    'opus'
  );
  assert.notEqual(status, 0);
  assert.doesNotMatch(stderr, /at Object\.<anonymous>/, 'no raw stack trace');
});

test('a phase file outside the plan dir is refused', () => {
  const dir = makeProfiledPlan({ [PHASE]: EASY });
  try {
    for (const escape of ['../outside.md', path.join(os.tmpdir(), 'abs.md')]) {
      const { status } = setModelExpectingFailure(dir, escape, 'opus');
      assert.notEqual(status, 0, `"${escape}" must not resolve outside the plan dir`);
    }
  } finally {
    cleanup(dir);
  }
});

test('an unprofiled plan is refused instead of getting an invented sidecar', () => {
  // Creating a sidecar here with no bodyHash would make every phase read stale to cook.
  const dir = makePlan({ [PHASE]: EASY });
  try {
    const { status, stderr } = setModelExpectingFailure(dir, PHASE, 'opus');
    assert.notEqual(status, 0);
    assert.match(stderr, /profile/i, 'the message must point at the missing step');
    assert.equal(fs.existsSync(path.join(dir, '.plan-profile.json')), false);
  } finally {
    cleanup(dir);
  }
});

// --- the spawn plan: every line has to be copyable as-is ------------------

function spawnPlan(dir) {
  return execFileSync(process.execPath, [CLI, 'spawn-plan', dir], { encoding: 'utf8' });
}

test('spawn-plan prints a ready-to-copy line per phase', () => {
  // Cook scored 0/40 when the model had to be looked up per phase, and 13/13 when it sat in
  // the text being followed. This exists to put it in the text.
  const dir = makeProfiledPlan({ [PHASE]: EASY });
  try {
    execFileSync(process.execPath, [CLI, 'set-model', dir, PHASE, 'sonnet'], { encoding: 'utf8' });
    const out = spawnPlan(dir);
    assert.match(out, /model="sonnet"/);
    assert.match(out, /description="phase-01-target — sonnet\/\w+"/);
  } finally {
    cleanup(dir);
  }
});

test('spawn-plan never prints a model that cannot be spawned', () => {
  // An unprofiled phase must print the fail-safe the resolver would return, not a placeholder
  // like "(unprofiled)" that would be copied straight into a spawn.
  const dir = makePlan({ 'phase-09-raw.md': EASY });
  try {
    const out = spawnPlan(dir);
    assert.match(out, /model="opus"/);
    assert.doesNotMatch(out, /model="\(/);
    assert.match(out, /unprofiled, fail-safe/);
  } finally {
    cleanup(dir);
  }
});

test('spawn-plan flags a blocked phase rather than handing over a spawn line', () => {
  const dir = makePlan({ 'phase-06-blocked.md': EASY });
  const file = path.join(dir, 'phase-06-blocked.md');
  try {
    fs.writeFileSync(
      file,
      fs
        .readFileSync(file, 'utf8')
        .replace('title: "T"', 'title: "T"\nmodel: opus\nmodelReason: "blocked:unverified-assumption"')
    );
    assert.match(spawnPlan(dir), /BLOCKED, do not cook/);
  } finally {
    cleanup(dir);
  }
});

test('spawn-plan on a directory with no phases is skipped, not failed', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ck-setmodel-empty-'));
  try {
    assert.match(spawnPlan(dir), /no-phase-files/);
  } finally {
    cleanup(dir);
  }
});

// --- the property that makes the ballot worth having ----------------------

test('a user pick survives a re-profile of an unchanged plan', () => {
  const dir = makeProfiledPlan({ [PHASE]: RISKY });
  try {
    setModel(dir, PHASE, 'sonnet');
    execFileSync(process.execPath, [CLI, 'profile', dir], { encoding: 'utf8' });
    assert.equal(resolvePhaseModel(dir, PHASE).model, 'sonnet');
  } finally {
    cleanup(dir);
  }
});

test('a user pick survives a re-profile after the phase body changed', () => {
  // This is what /plan validate and /plan red-team do: they rewrite phase bodies. Before
  // this behaviour existed, the first validate run silently discarded the user's choice.
  const dir = makeProfiledPlan({ [PHASE]: RISKY });
  try {
    setModel(dir, PHASE, 'sonnet');

    const file = path.join(dir, PHASE);
    fs.writeFileSync(file, fs.readFileSync(file, 'utf8') + '\n## Added by validate\n\nmore text\n');
    execFileSync(process.execPath, [CLI, 'profile', dir], { encoding: 'utf8' });

    const content = fs.readFileSync(file, 'utf8');
    assert.match(content, /^model: sonnet$/m, 'the pick is protected');
    assert.match(content, /^modelReason: "user-pick"$/m);
    assert.match(content, /^score: \d+$/m, 'the score is still re-derived from the new body');

    const r = resolvePhaseModel(dir, PHASE);
    assert.equal(r.model, 'sonnet');
    assert.equal(r.stale, false, 'the re-profile must refresh the hash it just invalidated');
  } finally {
    cleanup(dir);
  }
});

test('a computed grade is NOT protected when the body changes', () => {
  // Only `user-pick` is sticky. A machine-assigned model must follow the new body, or a
  // phase that grew into risky territory would keep its cheap model forever.
  const dir = makeProfiledPlan({ [PHASE]: EASY });
  try {
    assert.equal(resolvePhaseModel(dir, PHASE).model, 'sonnet');

    const file = path.join(dir, PHASE);
    fs.writeFileSync(
      file,
      fs.readFileSync(file, 'utf8') +
        '\n- `prisma/migrations/20260101_x/migration.sql`\n\nDROP COLUMN legacy after the lock race clears.\n'
    );
    execFileSync(process.execPath, [CLI, 'profile', dir], { encoding: 'utf8' });

    assert.equal(resolvePhaseModel(dir, PHASE).model, 'opus', 'cost appeared, the grade must follow');
    assert.match(fs.readFileSync(file, 'utf8'), /^complexity: high$/m);
  } finally {
    cleanup(dir);
  }
});
