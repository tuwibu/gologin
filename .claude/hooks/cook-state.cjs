#!/usr/bin/env node
/**
 * cook-state.cjs — Multi-phase plan progress tracker for the /cook skill.
 *
 * State file: <plan-dir>/.cook-state.json
 *
 * Commands:
 *   init <plan-dir> <total>           Create state, status=in-progress.
 *   update <plan-dir> <phase-name>    Mark a phase done.
 *   check <plan-dir>                  Print {status, done, total, isComplete} JSON to stdout.
 *   finalize <plan-dir>               Set status=complete.
 *
 * Exit codes:
 *   0 = OK (or fail-open: missing/corrupt state on `check`)
 *   1 = command error (bad args, write failure, etc.)
 *
 * Fail-open philosophy: missing state file on `check` returns
 *   {"status":"no-state","done":0,"total":0,"isComplete":true}
 * so callers treat "no plan context" the same as "completed" and proceed
 * with normal workflow-chain logic. Cook should only call `check` when
 * it KNOWS it ran with a plan-dir.
 *
 * Contract: .claude/rules/phase-completion-gate.md
 */

'use strict';

const fs = require('fs');
const path = require('path');

const STATE_FILE = '.cook-state.json';

function die(msg) {
  process.stderr.write(`cook-state: ${msg}\n`);
  process.exit(1);
}

function statePath(planDir) {
  return path.join(path.resolve(planDir), STATE_FILE);
}

function readState(planDir) {
  const p = statePath(planDir);
  if (!fs.existsSync(p)) return null;
  try {
    return JSON.parse(fs.readFileSync(p, 'utf8'));
  } catch (e) {
    return null;
  }
}

function writeState(planDir, state) {
  const p = statePath(planDir);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, JSON.stringify(state, null, 2) + '\n', 'utf8');
}

function nowIso() {
  return new Date().toISOString();
}

function cmdInit(planDir, totalRaw, epicDir) {
  const total = parseInt(totalRaw, 10);
  if (!Number.isFinite(total) || total < 1) die(`init: invalid total "${totalRaw}"`);
  if (!fs.existsSync(path.resolve(planDir))) die(`init: plan-dir does not exist: ${planDir}`);
  const state = {
    totalPhases: total,
    completedPhases: 0,
    status: 'in-progress',
    currentPhase: null,
    completedPhaseNames: [],
    // Set when this plan is a child of an epic (--epic <epic-dir>). Lets cook
    // detect the epic-boundary path on completion (snapshot + stop, no chain).
    epicDir: epicDir || null,
    lastUpdated: nowIso(),
  };
  writeState(planDir, state);
  process.stdout.write(`initialized ${total} phases at ${statePath(planDir)}\n`);
}

const METRIC_FLAGS = { '--tool-calls': 'toolCalls', '--duration-ms': 'durationMs', '--stuck': 'stuck' };

/** Keep only well-formed non-negative numbers; warn on the rest — metrics never block an update. */
function readMetrics(raw) {
  const metrics = {};
  for (const [flag, field] of Object.entries(METRIC_FLAGS)) {
    if (raw[flag] === undefined) continue;
    const n = Number(raw[flag]);
    if (raw[flag] === '' || !Number.isFinite(n) || n < 0) {
      process.stderr.write(`cook-state: ignoring ${flag} "${raw[flag]}" — expected a non-negative number\n`);
      continue;
    }
    metrics[field] = n;
  }
  return metrics;
}

function cmdUpdate(planDir, phaseName, verifiedExit, metricFlags) {
  if (!phaseName) die('update: missing <phase-name>');
  const state = readState(planDir);
  if (!state) die(`update: no state at ${statePath(planDir)} — run init first`);
  if (state.status === 'complete') die('update: state already complete — cannot update');
  if (!state.completedPhaseNames.includes(phaseName)) {
    state.completedPhaseNames.push(phaseName);
    state.completedPhases = state.completedPhaseNames.length;
  }
  const metrics = readMetrics(metricFlags || {});
  if (Object.keys(metrics).length) {
    state.phaseMetrics = Object.assign({}, state.phaseMetrics, { [phaseName]: metrics });
  }
  state.currentPhase = null;
  state.lastUpdated = nowIso();
  writeState(planDir, state);
  process.stdout.write(`${state.completedPhases}/${state.totalPhases} phases done\n`);
  warnOnModelDrift(planDir, phaseName);
  warnOnMissingVerification(planDir, phaseName, verifiedExit);
}

/**
 * Say so when a phase finished without its own check having run.
 *
 * The compile gate proves a phase builds and `/test` proves tested code behaves. Neither
 * touches a phase that produces prose, analysis, or SQL that will not execute until
 * production — and those are exactly the phases whose errors do not announce themselves.
 * Dimension F scores that; this is where the score is spent.
 *
 * Warns rather than blocks, like the model-drift warning above it. A verification command
 * that cannot run — wrong shell, missing tool, a phase legitimately finished by hand — must
 * not wedge a plan mid-flight. The point is that nobody can later claim it was checked.
 */
function warnOnMissingVerification(planDir, phaseName, verifiedExit) {
  let verify;
  let required;
  try {
    const v = require('./lib/phase-verification.cjs');
    const file = fs
      .readdirSync(planDir)
      .find((f) => f.startsWith(phaseName) && f.endsWith('.md'));
    if (!file) return;
    verify = v.readVerification(fs.readFileSync(path.join(planDir, file), 'utf8'));
    required = v.requiresVerification(v.readSidecarPhases(fs, path, planDir)[file]);
  } catch {
    return;
  }

  if (!verify.declared) {
    if (required) {
      process.stdout.write(
        `  ! ${phaseName} scores F>=2 — it can be wrong without anything noticing — but declares\n` +
          '    no "## Verification". Add a command that exits non-zero when the work is wrong,\n' +
          '    or state "none possible" and why.\n'
      );
    }
    return;
  }

  if (verify.none) {
    process.stdout.write(
      `  ! ${phaseName} declares no mechanical check is possible. Nothing has confirmed this\n` +
        '    phase beyond the agent that wrote it.\n'
    );
    return;
  }

  if (verifiedExit === undefined) {
    process.stdout.write(
      `  ! ${phaseName} declares a verification but nothing reported running it:\n` +
        `      ${verify.command}\n` +
        '    Run it, then re-run this update with --verified <exit-code>.\n'
    );
    return;
  }
  if (String(verifiedExit) !== '0') {
    process.stdout.write(
      `  ! ${phaseName} verification exited ${verifiedExit} — the phase is marked done but its\n` +
        '    own check says the work is wrong. Fix before continuing.\n'
    );
  }
}

/**
 * Say so, immediately, when a phase was marked done without a `developer` spawn on the model
 * its file declares.
 *
 * This is the earliest moment the drift is detectable. Measured on a real 14-phase run: every
 * spawn carried a hardcoded model, one of them contradicting its phase file, and nobody
 * noticed until the records were read by hand afterwards — by which point the whole plan had
 * been cooked at the wrong price. Reported at phase 1, it costs one phase instead of fourteen.
 *
 * Warns rather than blocks, and swallows its own errors. A phase can be legitimately finished
 * without a spawn — a trivial fix, a resumed session whose records live elsewhere — and
 * wedging a fourteen-phase cook over a detector`s blind spot would be worse than the drift it
 * is looking for.
 */
function warnOnModelDrift(planDir, phaseName) {
  let declared;
  let spawns;
  let matchPhase;
  try {
    const audit = require('./model-audit.cjs');
    matchPhase = audit.matchPhase;
    declared = audit.readDeclared(planDir);
    spawns = audit.readSpawns(process.env.CK_AUDIT_CWD || process.cwd());
  } catch {
    return;
  }

  const key = phaseName.match(/phase-(\d+)/i);
  if (!key) return;
  const entry = declared[`phase-${key[1]}`];
  if (!entry || !entry.model) return;

  // Anything older than the plan cannot belong to it. An earlier version passed 0 here and
  // silently matched ten `developer` spawns from unrelated plans four days old — all of which
  // happened to have run sonnet, so a phase that spawned nothing at all reported clean.
  let since;
  try {
    since = Math.min(
      ...Object.values(declared).map((d) => fs.statSync(path.join(planDir, d.file)).mtimeMs)
    );
  } catch {
    return;
  }

  const mine = spawns.filter(
    (s) => s.agentType === 'developer' && matchPhase(s.description, declared, since, s.at) === `phase-${key[1]}`
  );

  if (mine.length === 0) {
    process.stdout.write(
      `  ! ${phaseName} declares ${entry.model} but no developer spawn names it.\n` +
        `    Either it was implemented inline — which spends the session model, not ${entry.model} —\n` +
        `    or the spawn description did not start with the phase file basename.\n`
    );
    return;
  }
  const wrong = mine.filter((s) => s.ran && s.ran !== entry.model);
  if (wrong.length) {
    process.stdout.write(
      `  ! ${phaseName} declares ${entry.model} but ran ${wrong.map((s) => s.ran).join(', ')}.\n` +
        `    Resolve the model per phase immediately before each spawn; do not reuse one for the plan.\n`
    );
  }
}

function cmdCheck(planDir) {
  const state = readState(planDir);
  if (!state) {
    process.stdout.write(
      JSON.stringify({ status: 'no-state', done: 0, total: 0, isComplete: true }) + '\n',
    );
    return;
  }
  const isComplete =
    state.status === 'complete' || state.completedPhases >= state.totalPhases;
  process.stdout.write(
    JSON.stringify({
      status: state.status,
      done: state.completedPhases,
      total: state.totalPhases,
      isComplete,
      epicDir: state.epicDir || null,
      phaseMetrics: state.phaseMetrics || {},
    }) + '\n',
  );
}

function cmdFinalize(planDir) {
  const state = readState(planDir);
  if (!state) die(`finalize: no state at ${statePath(planDir)}`);
  state.status = 'complete';
  state.currentPhase = null;
  state.lastUpdated = nowIso();
  writeState(planDir, state);
  process.stdout.write(`finalized: ${state.completedPhases}/${state.totalPhases}\n`);
}

/** Extract `--epic <dir>` from argv; returns the value or null. */
function parseEpicFlag(argv) {
  const i = argv.indexOf('--epic');
  return i !== -1 && argv[i + 1] ? argv[i + 1] : null;
}

/** Extract `--verified <exit-code>`; returns the value or undefined when absent. */
function parseVerifiedFlag(argv) {
  const i = argv.indexOf('--verified');
  return i !== -1 && argv[i + 1] !== undefined ? argv[i + 1] : undefined;
}

/** Extract the raw --tool-calls / --duration-ms / --stuck values; absent flags stay undefined. */
function parseMetricFlags(argv) {
  const raw = {};
  for (const flag of Object.keys(METRIC_FLAGS)) {
    const i = argv.indexOf(flag);
    if (i !== -1 && argv[i + 1] !== undefined) raw[flag] = argv[i + 1];
  }
  return raw;
}

function main() {
  const argv = process.argv.slice(2);
  // Positional args, skipping any --flag and its value so flags can appear anywhere.
  const positional = [];
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--epic' || argv[i] === '--verified' || argv[i] in METRIC_FLAGS) { i++; continue; }
    positional.push(argv[i]);
  }
  const [cmd, planDir, arg] = positional;
  if (!cmd || !planDir) {
    process.stderr.write(
      'usage: cook-state.cjs <init|update|check|finalize> <plan-dir> [arg]\n' +
        '                     [--epic <epic-dir>] [--verified <exit-code>]\n' +
        '                     [--tool-calls <n>] [--duration-ms <ms>] [--stuck <n>]\n',
    );
    process.exit(1);
  }
  switch (cmd) {
    case 'init':
      return cmdInit(planDir, arg, parseEpicFlag(argv));
    case 'update':
      return cmdUpdate(planDir, arg, parseVerifiedFlag(argv), parseMetricFlags(argv));
    case 'check':
      return cmdCheck(planDir);
    case 'finalize':
      return cmdFinalize(planDir);
    default:
      die(`unknown command "${cmd}"`);
  }
}

try {
  main();
} catch (e) {
  die(e && e.message ? e.message : String(e));
}
