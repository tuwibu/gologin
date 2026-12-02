'use strict';

/**
 * Integration: the phase verification gate
 * Run: node --test .claude/hooks/__tests__/integration/phase-verification-gate.test.cjs
 *
 * Three layers have to agree, so all three are exercised against real fixtures:
 *   - `phase-verification.cjs` reads the block
 *   - `plan-profile.cjs spawn-plan` puts the command in front of cook
 *   - `cook-state.cjs update` says so afterwards when it did not run
 *
 * The property that matters most is that none of them blocks. A verification command can fail
 * to run for reasons unrelated to the work, and wedging a long cook over that would cost more
 * than the drift it looks for.
 */

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const REPO = path.resolve(__dirname, '..', '..', '..', '..');
const PROFILE = path.join(REPO, '.claude', 'hooks', 'plan-profile.cjs');
const COOK_STATE = path.join(REPO, '.claude', 'hooks', 'cook-state.cjs');
const CITATIONS = path.join(REPO, '.claude', 'hooks', 'check-doc-citations.cjs');
const { readVerification, requiresVerification } = require('../../lib/phase-verification.cjs');

const VERIFY_BLOCK = [
  '',
  '## Verification',
  '',
  '```bash',
  'node .claude/hooks/check-doc-citations.cjs plans/x/output-*.md',
  '```',
  '',
  'Fails when: a citation names a file that does not exist.',
  '',
].join('\n');

function makePlan(files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ck-verify-'));
  for (const [name, body] of Object.entries(files)) fs.writeFileSync(path.join(dir, name), body);
  return dir;
}

function phase(extra = '', fm = '') {
  return `---\nphase: 1\ntitle: "T"\nmodel: sonnet\nreasoningEffort: medium\n${fm}---\n\n## Related Code Files\n\nModify:\n- \`src/util/a.ts\`\n${extra}`;
}

/** Write a sidecar by hand so F is exactly what the test means to exercise. */
function sidecar(dir, phases) {
  fs.writeFileSync(path.join(dir, '.plan-profile.json'), JSON.stringify({ phases }, null, 2));
}

function run(cli, args, opts = {}) {
  try {
    return { status: 0, out: execFileSync(process.execPath, [cli, ...args], { encoding: 'utf8', ...opts }) };
  } catch (err) {
    return { status: err.status, out: String(err.stdout || '') + String(err.stderr || '') };
  }
}

function cleanup(dir) {
  fs.rmSync(dir, { recursive: true, force: true });
}

// --- reading the block ----------------------------------------------------

test('a fenced command is extracted from the Verification section', () => {
  const v = readVerification(phase(VERIFY_BLOCK));
  assert.equal(v.declared, true);
  assert.match(v.command, /check-doc-citations\.cjs/);
  assert.equal(v.none, null);
});

test('"none possible" is an answer, not a missing block', () => {
  const v = readVerification(phase('\n## Verification\n\nnone possible — the claim is a judgement call.\n'));
  assert.equal(v.declared, true);
  assert.equal(v.command, null);
  assert.match(v.none, /judgement call/);
});

test('a phase with no Verification section reads as undeclared', () => {
  const v = readVerification(phase());
  assert.deepEqual([v.declared, v.command, v.none], [false, null, null]);
});

test('the section stops at the next heading', () => {
  // Otherwise a fence belonging to a later section gets adopted as the command.
  const v = readVerification(
    phase('\n## Verification\n\n```bash\ntrue\n```\n\n## Risk Assessment\n\n```bash\nrm -rf /\n```\n')
  );
  assert.equal(v.command, 'true');
  assert.doesNotMatch(v.raw, /rm -rf/);
});

test('comment lines inside the fence are not run as the command', () => {
  const v = readVerification(phase('\n## Verification\n\n```bash\n# check the output\nnode x.cjs\n```\n'));
  assert.equal(v.command, 'node x.cjs');
});

// --- which phases are required to have one --------------------------------

test('F decides, and an unprofiled phase is not accused', () => {
  assert.equal(requiresVerification({ breakdown: { F: 2 } }), true);
  assert.equal(requiresVerification({ breakdown: { F: 3 } }), true);
  assert.equal(requiresVerification({ breakdown: { F: 1 } }), false);
  assert.equal(requiresVerification({ breakdown: {} }), false, 'no F scored is not a violation');
  assert.equal(requiresVerification(undefined), false, 'never profiled is not a violation');
});

// --- layer 2: it has to be in front of cook -------------------------------

test('spawn-plan prints the verify command under the phase it belongs to', () => {
  const dir = makePlan({ 'phase-01-write-docs.md': phase(VERIFY_BLOCK) });
  try {
    const { out } = run(PROFILE, ['spawn-plan', dir]);
    assert.match(out, /model="sonnet"/);
    assert.match(out, /\n\s+verify: node \.claude\/hooks\/check-doc-citations\.cjs/);
    assert.match(out, /--verified <exit-code>/, 'the reader must be told what to do with the result');
  } finally {
    cleanup(dir);
  }
});

test('spawn-plan flags a high-F phase that declares nothing', () => {
  const dir = makePlan({ 'phase-01-write-docs.md': phase() });
  sidecar(dir, { 'phase-01-write-docs.md': { breakdown: { F: 3 } } });
  try {
    assert.match(run(PROFILE, ['spawn-plan', dir]).out, /F=3, no verification declared/);
  } finally {
    cleanup(dir);
  }
});

test('spawn-plan stays quiet about a low-F phase', () => {
  const dir = makePlan({ 'phase-01-tweak.md': phase() });
  sidecar(dir, { 'phase-01-tweak.md': { breakdown: { F: 1 } } });
  try {
    const { out } = run(PROFILE, ['spawn-plan', dir]);
    assert.doesNotMatch(out, /verification/i, 'a no-op check is noise, not safety');
    assert.doesNotMatch(out, /--verified/);
  } finally {
    cleanup(dir);
  }
});

test('a BLOCKED phase keeps its own note rather than a verification one', () => {
  const dir = makePlan({
    'phase-01-x.md': phase('', 'modelReason: "blocked:unverified-assumption"\n'),
  });
  sidecar(dir, { 'phase-01-x.md': { breakdown: { F: 3 } } });
  try {
    const { out } = run(PROFILE, ['spawn-plan', dir]);
    assert.match(out, /BLOCKED, do not cook/);
    assert.doesNotMatch(out, /no verification declared/, 'do not cook beats how to check it');
  } finally {
    cleanup(dir);
  }
});

// --- layer 3: saying so afterwards ----------------------------------------

function markDone(dir, phaseName, extra = []) {
  run(COOK_STATE, ['init', dir, '1']);
  return run(COOK_STATE, ['update', dir, phaseName, ...extra]).out;
}

test('a declared verification that nobody ran is reported', () => {
  const dir = makePlan({ 'phase-01-write-docs.md': phase(VERIFY_BLOCK) });
  try {
    const out = markDone(dir, 'phase-01-write-docs');
    assert.match(out, /declares a verification but nothing reported running it/);
    assert.match(out, /check-doc-citations\.cjs/, 'print the command so it can be run now');
  } finally {
    cleanup(dir);
  }
});

test('a verification reported as passing is silent', () => {
  const dir = makePlan({ 'phase-01-write-docs.md': phase(VERIFY_BLOCK) });
  try {
    const out = markDone(dir, 'phase-01-write-docs', ['--verified', '0']);
    // The model-drift warning fires too (this fixture spawns nothing) — assert on this gate only.
    assert.doesNotMatch(out, /verification|Verification/);
    assert.match(out, /1\/1 phases done/);
  } finally {
    cleanup(dir);
  }
});

test('a verification reported as failing is reported loudly', () => {
  const dir = makePlan({ 'phase-01-write-docs.md': phase(VERIFY_BLOCK) });
  try {
    const out = markDone(dir, 'phase-01-write-docs', ['--verified', '1']);
    assert.match(out, /verification exited 1/);
    assert.match(out, /says the work is wrong/);
  } finally {
    cleanup(dir);
  }
});

test('a high-F phase declaring nothing is reported at completion too', () => {
  const dir = makePlan({ 'phase-01-write-docs.md': phase() });
  sidecar(dir, { 'phase-01-write-docs.md': { breakdown: { F: 2 } } });
  try {
    assert.match(markDone(dir, 'phase-01-write-docs'), /scores F>=2/);
  } finally {
    cleanup(dir);
  }
});

test('"none possible" is recorded rather than passed over in silence', () => {
  const dir = makePlan({
    'phase-01-judgement.md': phase('\n## Verification\n\nnone possible — it is a judgement call.\n'),
  });
  try {
    assert.match(markDone(dir, 'phase-01-judgement'), /Nothing has confirmed this/);
  } finally {
    cleanup(dir);
  }
});

test('a low-F phase with no block passes without noise', () => {
  const dir = makePlan({ 'phase-01-tweak.md': phase() });
  sidecar(dir, { 'phase-01-tweak.md': { breakdown: { F: 0 } } });
  try {
    const out = markDone(dir, 'phase-01-tweak');
    assert.doesNotMatch(out, /Verification/i);
  } finally {
    cleanup(dir);
  }
});

test('none of it ever blocks the phase from being marked done', () => {
  const dir = makePlan({ 'phase-01-write-docs.md': phase(VERIFY_BLOCK) });
  sidecar(dir, { 'phase-01-write-docs.md': { breakdown: { F: 3 } } });
  try {
    for (const extra of [[], ['--verified', '1'], ['--verified', '127']]) {
      fs.rmSync(path.join(dir, '.cook-state.json'), { force: true });
      assert.match(markDone(dir, 'phase-01-write-docs', extra), /1\/1 phases done/);
    }
  } finally {
    cleanup(dir);
  }
});

// --- the worked example ---------------------------------------------------

test('the citation checker fails a document that cites a line past the end of a file', () => {
  const dir = makePlan({
    'output-bad.md': 'The guard lives at `.claude/hooks/cook-state.cjs:999999`.\n',
  });
  try {
    const r = run(CITATIONS, [path.join(dir, 'output-bad.md')], { env: { ...process.env, CK_REPO_ROOT: REPO } });
    assert.equal(r.status, 1);
    assert.match(r.out, /has \d+ lines/);
  } finally {
    cleanup(dir);
  }
});

test('a bare basename living in a subdirectory is not a false alarm', () => {
  // The first version reported two unresolved citations on a document whose citations were all
  // correct: the file was real, it just sat in a `__tests__/` directory. A checker that cries
  // wolf gets ignored, which costs more than the check was worth.
  const dir = makePlan({ 'output-ok.md': 'See `complexity-rules.test.cjs:1` for the cases.\n' });
  try {
    const r = run(CITATIONS, [path.join(dir, 'output-ok.md')], { env: { ...process.env, CK_REPO_ROOT: REPO } });
    assert.equal(r.status, 0, 'the file exists under lib/__tests__/');
    assert.match(r.out, /All 1 citations resolve/);
  } finally {
    cleanup(dir);
  }
});

test('no paths, or paths matching nothing, is a usage error rather than a pass', () => {
  assert.equal(run(CITATIONS, []).status, 2);
  assert.equal(run(CITATIONS, [path.join(os.tmpdir(), 'ck-nope-*.md')]).status, 2,
    'an empty match must not read as "everything resolved"');
});
