'use strict';

/**
 * Integration: model-audit.cjs
 * Run: node --test .claude/hooks/__tests__/integration/model-audit.test.cjs
 *
 * The audit exists because the declared model is only ever an instruction at spawn time, and
 * instructions drift. Its own first draft then produced six mismatches that never happened,
 * by attributing an unrelated plan's "phase 01" to this one — so most of what is covered here
 * is the audit refusing to accuse.
 *
 * A fake ~/.claude/projects tree is built in a temp dir and pointed at with HOME.
 */

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const REPO = path.resolve(__dirname, '..', '..', '..', '..');
const CLI = path.join(REPO, '.claude', 'hooks', 'model-audit.cjs');
const FAKE_CWD = 'd:\\code\\tu\\demo\\demo-api';

function makeWorld() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ck-audit-'));
  const planDir = path.join(root, 'plan');
  const subagents = path.join(root, 'home', '.claude', 'projects', 'd--code-tu-demo-demo-api', 's1', 'subagents');
  fs.mkdirSync(planDir, { recursive: true });
  fs.mkdirSync(subagents, { recursive: true });
  return { root, planDir, subagents, home: path.join(root, 'home') };
}

function addPhase(planDir, file, model) {
  fs.writeFileSync(
    path.join(planDir, file),
    `---\nphase: 1\ntitle: "T"\nmodel: ${model}\nreasoningEffort: medium\n---\n\n# body\n`
  );
}

/** A recorded spawn: the meta the harness writes plus the transcript naming the real model. */
function addSpawn(subagents, id, { agentType, description, requested, ran, ageMs = 0 }) {
  const meta = path.join(subagents, `agent-${id}.meta.json`);
  const body = { agentType, description, toolUseId: `t-${id}`, spawnDepth: 1 };
  if (requested) body.model = requested;
  fs.writeFileSync(meta, JSON.stringify(body));
  fs.writeFileSync(path.join(subagents, `agent-${id}.jsonl`), `{"model":"claude-${ran}-5","x":1}\n`);
  if (ageMs) {
    const when = new Date(Date.now() - ageMs);
    fs.utimesSync(meta, when, when);
  }
}

function run(planDir, home) {
  try {
    const stdout = execFileSync(process.execPath, [CLI, planDir], {
      encoding: 'utf8',
      env: { ...process.env, HOME: home, USERPROFILE: home, CK_AUDIT_CWD: FAKE_CWD },
    });
    return { status: 0, stdout };
  } catch (err) {
    return { status: err.status, stdout: String(err.stdout || '') };
  }
}

function cleanup(root) {
  fs.rmSync(root, { recursive: true, force: true });
}

// --- the failure it was built to catch ------------------------------------

test('a phase run on a model its file did not declare is reported and fails', () => {
  const w = makeWorld();
  try {
    addPhase(w.planDir, 'phase-12-envelope-source.md', 'sonnet');
    addSpawn(w.subagents, 'a1', {
      agentType: 'developer',
      description: 'Implement phase-12-envelope-source',
      requested: 'opus',
      ran: 'opus',
    });

    const r = run(w.planDir, w.home);
    assert.equal(r.status, 1, 'a mismatch must fail, so CI can gate on it');
    assert.match(r.stdout, /phase-12.*want sonnet.*ran opus.*MISMATCH/);
  } finally {
    cleanup(w.root);
  }
});

test('a matching spawn passes and says how many were checked', () => {
  const w = makeWorld();
  try {
    addPhase(w.planDir, 'phase-03-widget.md', 'opus');
    addSpawn(w.subagents, 'b1', {
      agentType: 'developer',
      description: 'Implement phase-03-widget',
      requested: 'opus',
      ran: 'opus',
    });

    const r = run(w.planDir, w.home);
    assert.equal(r.status, 0);
    assert.match(r.stdout, /All 1 audited spawn/);
  } finally {
    cleanup(w.root);
  }
});

// --- refusing to accuse ---------------------------------------------------

test('an older plan\'s "phase 01" is not attributed to this plan', () => {
  // The first draft did exactly this and reported six mismatches that never happened.
  const w = makeWorld();
  try {
    addPhase(w.planDir, 'phase-01-tenant-leak.md', 'opus');
    addSpawn(w.subagents, 'c1', {
      agentType: 'developer',
      description: 'Implement phase 01 obs migration',
      ran: 'sonnet',
      ageMs: 30 * 24 * 60 * 60 * 1000,
    });

    const r = run(w.planDir, w.home);
    assert.equal(r.status, 0, 'work predating the plan cannot belong to it');
    assert.doesNotMatch(r.stdout, /MISMATCH/);
  } finally {
    cleanup(w.root);
  }
});

test('a spawn naming the phase slug is matched however old it looks', () => {
  const w = makeWorld();
  try {
    addPhase(w.planDir, 'phase-05-inflight.md', 'fable');
    addSpawn(w.subagents, 'd1', {
      agentType: 'developer',
      description: 'Implement phase-05-inflight',
      ran: 'opus',
      ageMs: 30 * 24 * 60 * 60 * 1000,
    });

    const r = run(w.planDir, w.home);
    assert.equal(r.status, 1, 'the slug is plan-specific, so age proves nothing against it');
    assert.match(r.stdout, /want fable.*ran opus/);
  } finally {
    cleanup(w.root);
  }
});

test('nothing auditable is reported as nothing auditable, not as success', () => {
  const w = makeWorld();
  try {
    addPhase(w.planDir, 'phase-07-images.md', 'opus');
    addSpawn(w.subagents, 'e1', {
      agentType: 'developer',
      description: 'Implement source envelope',
      requested: 'opus',
      ran: 'opus',
    });

    const r = run(w.planDir, w.home);
    assert.match(r.stdout, /Nothing could be audited/);
    assert.doesNotMatch(r.stdout, /matched their phase/);
    assert.match(r.stdout, /name no phase/);
  } finally {
    cleanup(w.root);
  }
});

// --- the second finding ---------------------------------------------------

test('an override on a pinned reviewer is surfaced', () => {
  const w = makeWorld();
  try {
    addPhase(w.planDir, 'phase-02-thing.md', 'opus');
    addSpawn(w.subagents, 'f1', {
      agentType: 'code-reviewer',
      description: 'Red team security adversary',
      requested: 'opus',
      ran: 'opus',
    });

    const r = run(w.planDir, w.home);
    assert.match(r.stdout, /pinned reviewer spawn\(s\) carried a model override/);
    assert.match(r.stdout, /comparable across cycles/);
  } finally {
    cleanup(w.root);
  }
});

// --- it must never take a session down ------------------------------------

test('a plan with no phase files is skipped, not failed', () => {
  const w = makeWorld();
  try {
    const r = run(w.planDir, w.home);
    assert.equal(r.status, 0);
    assert.match(r.stdout, /no-phase-files/);
  } finally {
    cleanup(w.root);
  }
});

test('an unreadable subagent record is skipped rather than thrown on', () => {
  const w = makeWorld();
  try {
    addPhase(w.planDir, 'phase-04-x.md', 'opus');
    fs.writeFileSync(path.join(w.subagents, 'agent-bad.meta.json'), '{ not json');
    addSpawn(w.subagents, 'g1', {
      agentType: 'developer',
      description: 'Implement phase-04-x',
      requested: 'opus',
      ran: 'opus',
    });

    const r = run(w.planDir, w.home);
    assert.equal(r.status, 0);
    assert.match(r.stdout, /All 1 audited spawn/);
  } finally {
    cleanup(w.root);
  }
});

// --- the same check, fired at phase-completion time -----------------------

/**
 * `cook-state.cjs update` runs after every phase, which is the earliest moment drift is
 * detectable. Catching it there costs one phase; catching it in the post-hoc audit costs
 * however many phases ran before anyone looked.
 */
const COOK_STATE = path.join(REPO, '.claude', 'hooks', 'cook-state.cjs');

function markDone(planDir, home, phaseName) {
  execFileSync(process.execPath, [COOK_STATE, 'init', planDir, '1'], { encoding: 'utf8' });
  return execFileSync(process.execPath, [COOK_STATE, 'update', planDir, phaseName], {
    encoding: 'utf8',
    env: { ...process.env, HOME: home, USERPROFILE: home, CK_AUDIT_CWD: FAKE_CWD },
  });
}

test('marking a phase done warns when it ran on the wrong model', () => {
  const w = makeWorld();
  try {
    addPhase(w.planDir, 'phase-12-envelope.md', 'sonnet');
    addSpawn(w.subagents, 'h1', {
      agentType: 'developer',
      description: 'phase-12-envelope — opus/high',
      requested: 'opus',
      ran: 'opus',
    });

    assert.match(markDone(w.planDir, w.home, 'phase-12-envelope'), /declares sonnet but ran opus/);
  } finally {
    cleanup(w.root);
  }
});

test('marking a phase done warns when nothing was spawned for it at all', () => {
  const w = makeWorld();
  try {
    addPhase(w.planDir, 'phase-12-envelope.md', 'sonnet');
    const out = markDone(w.planDir, w.home, 'phase-12-envelope');
    assert.match(out, /no developer spawn names it/);
    assert.match(out, /implemented inline/, 'name the cost, not just the omission');
  } finally {
    cleanup(w.root);
  }
});

test('a phase that ran on its declared model passes without noise', () => {
  const w = makeWorld();
  try {
    addPhase(w.planDir, 'phase-12-envelope.md', 'sonnet');
    addSpawn(w.subagents, 'i1', {
      agentType: 'developer',
      description: 'phase-12-envelope — sonnet/medium',
      requested: 'sonnet',
      ran: 'sonnet',
    });

    const out = markDone(w.planDir, w.home, 'phase-12-envelope');
    assert.doesNotMatch(out, /!/);
    assert.match(out, /1\/1 phases done/);
  } finally {
    cleanup(w.root);
  }
});

test('an older plan\'s spawns cannot silence the warning', () => {
  // Measured on a real run: the warning passed `since = 0`, matched ten developer spawns from
  // unrelated plans four days old, and — because those had all run sonnet — reported clean on
  // a phase that spawned nothing at all. The audit already had this guard; the warning did not.
  const w = makeWorld();
  try {
    addPhase(w.planDir, 'phase-01-fresh-work.md', 'sonnet');
    addSpawn(w.subagents, 'j1', {
      agentType: 'developer',
      description: 'Implement phase-01 of something else entirely',
      ran: 'sonnet',
      ageMs: 4 * 24 * 60 * 60 * 1000,
    });

    const out = markDone(w.planDir, w.home, 'phase-01-fresh-work');
    assert.match(out, /no developer spawn names it/, 'the stale match must not count as coverage');
  } finally {
    cleanup(w.root);
  }
});

test('the warning never blocks the phase from being marked done', () => {
  // A phase can be legitimately finished without a spawn. Wedging a fourteen-phase cook over
  // a blind spot in the detector would be worse than the drift it looks for.
  const w = makeWorld();
  try {
    addPhase(w.planDir, 'phase-12-envelope.md', 'fable');
    assert.match(markDone(w.planDir, w.home, 'phase-12-envelope'), /1\/1 phases done/);
  } finally {
    cleanup(w.root);
  }
});

// --- telling the two Opuses apart -----------------------------------------

/** Like addSpawn, but writes the transcript's model id verbatim instead of assuming `-5`. */
function addSpawnRaw(subagents, id, { agentType, description, ranId }) {
  fs.writeFileSync(
    path.join(subagents, `agent-${id}.meta.json`),
    JSON.stringify({ agentType, description, toolUseId: `t-${id}`, spawnDepth: 1 })
  );
  fs.writeFileSync(path.join(subagents, `agent-${id}.jsonl`), `{"model":"${ranId}","x":1}\n`);
}

test('an opus phase that actually ran on Opus 4.8 is caught', () => {
  // Both ids begin `claude-opus-`, and the plain tier rule drops everything from the first
  // digit — so a stale frontmatter pin would have been reported as a clean match.
  const w = makeWorld();
  try {
    addPhase(w.planDir, 'phase-04-importer.md', 'opus');
    addSpawnRaw(w.subagents, 'c1', {
      agentType: 'developer',
      description: 'phase-04-importer — opus/medium',
      ranId: 'claude-opus-4-8',
    });

    const r = run(w.planDir, w.home);
    assert.equal(r.status, 1);
    assert.match(r.stdout, /phase-04.*want opus .*ran opus-4\.8.*MISMATCH/);
  } finally {
    cleanup(w.root);
  }
});

test('an opus phase that ran on Opus 5 matches', () => {
  const w = makeWorld();
  try {
    addPhase(w.planDir, 'phase-05-mapper.md', 'opus');
    addSpawnRaw(w.subagents, 'c2', {
      agentType: 'developer',
      description: 'phase-05-mapper — opus/medium',
      ranId: 'claude-opus-5',
    });

    const r = run(w.planDir, w.home);
    assert.equal(r.status, 0);
    assert.match(r.stdout, /All 1 audited spawn/);
  } finally {
    cleanup(w.root);
  }
});

test('a tester spawn is listed but never judged against the phase grade', () => {
  // Cook passes the phase model to `developer` only; `tester` keeps its own tier. Flagging it
  // would report drift in a value nobody sets.
  const w = makeWorld();
  try {
    addPhase(w.planDir, 'phase-06-parser.md', 'sonnet');
    addSpawnRaw(w.subagents, 'c3', {
      agentType: 'tester',
      description: 'phase-06-parser — tests',
      ranId: 'claude-opus-5',
    });

    const r = run(w.planDir, w.home);
    assert.equal(r.status, 0, 'a tester on its own tier is not a mismatch');
    assert.doesNotMatch(r.stdout, /MISMATCH/);
    assert.match(r.stdout, /phase-06.*ran opus.*tester/);
    assert.match(r.stdout, /no developer spawn named a phase/, 'nothing was actually audited');
  } finally {
    cleanup(w.root);
  }
});
