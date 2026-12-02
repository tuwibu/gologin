#!/usr/bin/env node
'use strict';

/**
 * plan-profile.cjs — grade every phase in a plan directory and record the result.
 *
 * Usage:
 *   node .claude/hooks/plan-profile.cjs profile <plan-dir>
 *   echo '{"phase-03-x.md":{"grade":"high","reason":"..."}}' | \
 *     node .claude/hooks/plan-profile.cjs profile <plan-dir> --stdin-raises
 *   node .claude/hooks/plan-profile.cjs show <plan-dir>
 *   node .claude/hooks/plan-profile.cjs digest <plan-dir>
 *
 * Writes `complexity`, `model` and `modelReason` into each phase file's frontmatter,
 * plus `<plan-dir>/.plan-profile.json` carrying per-phase mtimes so a later cook can
 * tell whether a phase changed after it was graded.
 *
 * Agent raises arrive on stdin. They are merged through mergeAgentGrade, which drops
 * anything at or below the rule floor — the raise-only rule lives in code, not in a
 * prompt.
 */

const fs = require('fs');
const path = require('path');
const {
  parseFrontmatter,
  updateFrontmatter,
  bodyHash,
} = require('./lib/frontmatter-utils.cjs');
const { scorePhase, MODES } = require('./lib/phase-rubric.cjs');
const { VALID_MODELS, spawnParam } = require('./lib/phase-model-resolver.cjs');
const {
  readVerification,
  requiresVerification,
  readSidecarPhases,
} = require('./lib/phase-verification.cjs');
const { renderDigest } = require('./lib/plan-digest.cjs');
const { PHASE_FILE_LIMIT, countCodeFiles } = require('./lib/complexity-rules.cjs');

const SIDECAR = '.plan-profile.json';

/** Marks a model chosen by a human rather than derived from the phase's file list. */
const USER_PICK = 'user-pick';

/**
 * Frontmatter values round-trip verbatim, so a written `"user-pick"` reads back with its
 * quotes. Strip them the same way the resolver does, or the two disagree about equality.
 */
function unquote(value) {
  return typeof value === 'string' ? value.replace(/^["']|["']$/g, '') : '';
}

function listPhaseFiles(planDir) {
  if (!fs.existsSync(planDir)) return [];
  return fs
    .readdirSync(planDir)
    .filter((f) => /^phase-\d+.*\.md$/i.test(f))
    .sort();
}

function readStdinRaises() {
  let raw = '';
  try {
    raw = fs.readFileSync(0, 'utf8').trim();
  } catch {
    return {};
  }
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    // A malformed raise payload must not silently become "no risk found".
    process.stderr.write('[plan-profile] ignoring unparseable raises on stdin\n');
    return {};
  }
}

function readSidecar(planDir) {
  const file = path.join(planDir, SIDECAR);
  if (!fs.existsSync(file)) return { phases: {} };
  try {
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
    return parsed && parsed.phases ? parsed : { phases: {} };
  } catch {
    return { phases: {} };
  }
}

function profile(planDir, useStdin, mode = 'balanced') {
  const files = listPhaseFiles(planDir);
  if (files.length === 0) {
    process.stdout.write('no-phase-files\n');
    return 0;
  }

  const raises = useStdin ? readStdinRaises() : {};
  const previous = readSidecar(planDir).phases;
  const sidecar = { profiledAt: new Date().toISOString(), mode, phases: {} };
  const rows = [];

  for (const file of files) {
    const abs = path.join(planDir, file);
    const content = fs.readFileSync(abs, 'utf8');
    const hash = bodyHash(content);
    const prior = previous[file];
    const fm = parseFrontmatter(content) || {};

    // Body unchanged since the last profile → keep whatever the file says, including a
    // hand-edited `model:`. Re-grading here would silently undo the user's override.
    if (prior && prior.bodyHash === hash && fm.model) {
      const kept = {
        complexity: fm.complexity || prior.complexity,
        model: fm.model,
        reason: prior.reason,
        bodyHash: hash,
        mtimeMs: fs.statSync(abs).mtimeMs,
      };
      sidecar.phases[file] = kept;
      rows.push({ file, grade: kept.complexity, model: kept.model, reason: `${kept.reason} (kept)` });
      continue;
    }

    const scored = scorePhase(content, raises[file] || null, { mode });

    // A model a human chose survives a body edit. `/plan validate` and `/plan red-team`
    // rewrite phase bodies, and without this the first gate after the ballot would silently
    // discard the pick. Only `model` is sticky — the score still follows the new body, so a
    // phase that grew into risky territory still reports it.
    if (unquote(fm.modelReason) === USER_PICK && VALID_MODELS.has(unquote(fm.model))) {
      const model = unquote(fm.model);
      const updated = updateFrontmatter(content, {
        complexity: scored.complexity,
        score: scored.score,
      });
      if (updated !== content) fs.writeFileSync(abs, updated);
      sidecar.phases[file] = {
        complexity: scored.complexity,
        model,
        reasoningEffort: scored.reasoningEffort,
        score: scored.score,
        breakdown: scored.breakdown,
        reason: USER_PICK,
        bodyHash: bodyHash(updated),
        mtimeMs: fs.statSync(abs).mtimeMs,
      };
      rows.push({
        file,
        grade: scored.complexity,
        model,
        effort: scored.reasoningEffort,
        score: scored.score,
        reason: `${USER_PICK} (kept, floor ${scored.model}/${scored.reasoningEffort})`,
      });
      continue;
    }

    // A blocked phase still gets a model written so cook never reads a missing field as a
    // grade; the gate is what stops it, and it is loud in both the file and the table.
    const model = scored.model || 'opus';
    const effort = scored.reasoningEffort || 'high';
    const reason = scored.gates.length ? `${scored.reason}, ${scored.gates.join(', ')}` : scored.reason;

    const updated = updateFrontmatter(content, {
      complexity: scored.complexity,
      model,
      reasoningEffort: effort,
      score: scored.score,
      modelReason: JSON.stringify(reason),
    });
    if (updated !== content) fs.writeFileSync(abs, updated);

    sidecar.phases[file] = {
      complexity: scored.complexity,
      model,
      reasoningEffort: effort,
      score: scored.score,
      breakdown: scored.breakdown,
      evidence: scored.evidence,
      gates: scored.gates,
      reason,
      bodyHash: bodyHash(updated),
      mtimeMs: fs.statSync(abs).mtimeMs,
    };
    rows.push({ file, grade: scored.complexity, model, effort, score: scored.score, reason });
  }

  fs.writeFileSync(path.join(planDir, SIDECAR), JSON.stringify(sidecar, null, 2) + '\n');
  printTable(rows, mode);
  printOversizedWarnings(planDir, files);
  return 0;
}

/** Warn only — an oversized phase still profiles and cooks; the planner is expected to split it. */
function printOversizedWarnings(planDir, files) {
  for (const file of files) {
    const count = countCodeFiles(fs.readFileSync(path.join(planDir, file), 'utf8'));
    if (count > PHASE_FILE_LIMIT) {
      const num = (file.match(/^phase-(\d+)/i) || [])[1] || '??';
      process.stdout.write(`  ${num}  oversized: ${count} files > ${PHASE_FILE_LIMIT} — split
`);
    }
  }
}

function printTable(rows, mode) {
  process.stdout.write(`Phase score (mode: ${mode})\n`);
  for (const r of rows) {
    const num = (r.file.match(/^phase-(\d+)/i) || [])[1] || '??';
    const blocked = /\bblocked:/.test(r.reason) ? ' BLOCKED' : '';
    process.stdout.write(
      `  ${num}  ${String(r.score).padStart(2)}  ${(r.model + '/' + r.effort).padEnd(16)}${blocked} ${r.reason}\n`
    );
  }
  const tally = rows.reduce((acc, r) => {
    const k = `${r.model}/${r.effort}`;
    acc[k] = (acc[k] || 0) + 1;
    return acc;
  }, {});
  process.stdout.write(
    `  → ${Object.entries(tally).map(([k, n]) => `${k}×${n}`).join('  ')}\n`
  );
  if (rows.some((r) => /\bblocked:/.test(r.reason))) {
    process.stdout.write('BLOCKED phases carry an unverified assumption — fix the phase file, do not cook them.\n');
  }
  process.stdout.write('Override with: plan-profile.cjs set-model <plan-dir> <phase-file> <model>\n');
}

/**
 * Record a human's model choice for one phase.
 *
 * Validation happens before any write, so a rejected model leaves the phase file
 * byte-identical — a half-applied override would hand cook a value it cannot resolve.
 *
 * The sidecar's `bodyHash` is deliberately left alone: `bodyHash` ignores frontmatter, so a
 * `model:` edit is not a content change and must not read as stale.
 */
function setModel(planDir, phaseFile, model) {
  if (!VALID_MODELS.has(model)) {
    const roster = [...VALID_MODELS].join(', ');
    process.stderr.write(`[plan-profile] unknown model "${model}" — expected one of: ${roster}\n`);
    return 1;
  }

  const abs = path.resolve(planDir, phaseFile);
  if (path.dirname(abs) !== path.resolve(planDir)) {
    process.stderr.write(`[plan-profile] phase file must live in the plan dir: ${phaseFile}\n`);
    return 1;
  }
  if (!fs.existsSync(abs)) {
    process.stderr.write(`[plan-profile] no such phase file: ${abs}\n`);
    return 1;
  }

  const sidecarPath = path.join(path.resolve(planDir), SIDECAR);
  if (!fs.existsSync(sidecarPath)) {
    // Inventing a sidecar here would give every phase a missing bodyHash, which the resolver
    // reads as stale — the whole plan would silently fall back to opus.
    process.stderr.write(`[plan-profile] no profile yet — run "profile ${planDir}" first\n`);
    return 1;
  }

  let parsed;
  try {
    parsed = JSON.parse(fs.readFileSync(sidecarPath, 'utf8'));
  } catch {
    process.stderr.write(`[plan-profile] unreadable ${SIDECAR} — run "profile ${planDir}" again\n`);
    return 1;
  }
  if (!parsed || !parsed.phases || !parsed.phases[phaseFile]) {
    process.stderr.write(`[plan-profile] ${phaseFile} is not in ${SIDECAR} — re-run profile\n`);
    return 1;
  }

  const content = fs.readFileSync(abs, 'utf8');
  const updated = updateFrontmatter(content, {
    model,
    modelReason: JSON.stringify(USER_PICK),
  });
  if (updated !== content) fs.writeFileSync(abs, updated);

  parsed.phases[phaseFile].model = model;
  parsed.phases[phaseFile].reason = USER_PICK;
  fs.writeFileSync(sidecarPath, JSON.stringify(parsed, null, 2) + '\n');

  process.stdout.write(`${phaseFile} → ${model} (${USER_PICK})\n`);
  return 0;
}

/**
 * Print the spawn line for every phase, ready to copy.
 *
 * Cook was already told to resolve the model per phase, and measured 0 for 40 on a real run:
 * it picked one model and reused it, because the value lived in a file it had to remember to
 * open again for each phase. The same user's hand-written prompt put the model in the phase
 * heading itself — "PHASE 1 — SCOUT (use Sonnet)" — and got 13 out of 13.
 *
 * The difference is not the mechanism. It is whether the model is in front of you at the
 * moment you spawn, or behind a lookup. This turns fourteen lookups into one read.
 */
function spawnPlan(planDir) {
  const files = listPhaseFiles(planDir);
  if (files.length === 0) {
    process.stdout.write('no-phase-files\n');
    return 0;
  }

  const sidecarPhases = readSidecarPhases(fs, path, planDir);
  let anyVerify = false;

  process.stdout.write(`Spawn plan — ${path.basename(planDir)}\n`);
  for (const file of files) {
    const content = fs.readFileSync(path.join(planDir, file), 'utf8');
    const fm = parseFrontmatter(content) || {};
    // Every line has to be copyable as-is. An unprofiled phase prints the fail-safe the
    // resolver would return anyway, flagged — never a placeholder that spawns as a bad model.
    const declared = unquote(fm.model);
    const model = declared || 'opus';
    const effort = unquote(fm.reasoningEffort) || (declared ? 'medium' : 'high');
    const reason = unquote(fm.modelReason);
    const slug = file.replace(/\.md$/i, '');
    const verify = readVerification(content);
    const mustVerify = requiresVerification(sidecarPhases[file]);
    const note = /\bblocked:/.test(reason)
      ? '  ← BLOCKED, do not cook'
      : declared
        ? mustVerify && !verify.declared
          ? `  ← F=${sidecarPhases[file].breakdown.F}, no verification declared`
          : ''
        : '  ← unprofiled, fail-safe';
    const modelField = `model="${spawnParam(model)}"`;
    process.stdout.write(
      `  ${modelField}  description="${slug} — ${model}/${effort}"${note}\n`
    );
    // The command has to be here, not one lookup away — the same reason the model is.
    if (verify.command) {
      anyVerify = true;
      process.stdout.write(`      verify: ${verify.command}\n`);
    } else if (verify.none) {
      process.stdout.write('      verify: none possible — check the phase for why\n');
    }
  }
  process.stdout.write(
    'Copy these verbatim. Do not choose one model and reuse it — that is the failure this exists to stop.\n'
  );
  if (anyVerify) {
    process.stdout.write(
      'Run each verify line after its phase, then pass the result:\n' +
        '  cook-state.cjs update <plan-dir> <phase> --verified <exit-code>\n'
    );
  }
  return 0;
}

/**
 * Print every phase as prose-adjacent lines: time estimate, model, reasoning effort, score
 * breakdown, verification and what the phase is for.
 *
 * `show` dumps the sidecar raw and `spawn-plan` prints only the spawn line — neither is
 * readable as "what is this plan going to do, and why is that phase on that model". This is
 * the read-back surface `/plan explain` narrates from. Read-only.
 */
function digest(planDir) {
  process.stdout.write(renderDigest({ fs, path }, planDir));
  return 0;
}

function show(planDir) {
  const file = path.join(planDir, SIDECAR);
  if (!fs.existsSync(file)) {
    process.stdout.write('no-profile\n');
    return 0;
  }
  process.stdout.write(fs.readFileSync(file, 'utf8'));
  return 0;
}

function main() {
  const [cmd, planDir, ...rest] = process.argv.slice(2);
  if (!cmd || !planDir) {
    process.stderr.write(
      'usage: plan-profile.cjs profile <plan-dir> [--stdin-raises] [--mode balanced|economy]\n' +
        '       plan-profile.cjs show <plan-dir>\n' +
        '       plan-profile.cjs digest <plan-dir>\n' +
        '       plan-profile.cjs spawn-plan <plan-dir>\n' +
        '       plan-profile.cjs set-model <plan-dir> <phase-file> <model>\n'
    );
    process.exit(1);
  }
  const abs = path.resolve(planDir);
  if (cmd === 'profile') {
    const i = rest.indexOf('--mode');
    const mode = i !== -1 ? rest[i + 1] : 'balanced';
    if (!MODES[mode]) {
      process.stderr.write(`[plan-profile] unknown mode "${mode}" — expected: ${Object.keys(MODES).join(', ')}\n`);
      process.exit(1);
    }
    process.exit(profile(abs, rest.includes('--stdin-raises'), mode));
  }
  if (cmd === 'show') process.exit(show(abs));
  if (cmd === 'digest') process.exit(digest(abs));
  if (cmd === 'spawn-plan') process.exit(spawnPlan(abs));
  if (cmd === 'set-model') {
    const [phaseFile, model] = rest;
    if (!phaseFile || model === undefined) {
      process.stderr.write('usage: plan-profile.cjs set-model <plan-dir> <phase-file> <model>\n');
      process.exit(1);
    }
    process.exit(setModel(abs, phaseFile, model));
  }
  process.stderr.write(`unknown command: ${cmd}\n`);
  process.exit(1);
}

// Profiling must never take a plan down with it.
try {
  main();
} catch (err) {
  process.stderr.write(`[plan-profile] ${err.message}\n`);
  process.exit(1);
}
