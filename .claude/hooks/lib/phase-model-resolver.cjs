'use strict';

/**
 * phase-model-resolver.cjs
 *
 * Decides which model `/cook` should spawn `developer` on for a given phase.
 *
 * The grade lives in the phase file's frontmatter, so a fresh chat cooking
 * `plans/x/` reaches the same answer as the session that planned it — the session
 * model does not participate. Cook's own orchestration still runs on the session
 * model; a skill cannot change that, and this resolver does not pretend otherwise.
 *
 * Every path that cannot *prove* a grade returns opus. Not knowing what a phase
 * costs is not evidence that it is cheap, and the two failure directions are not
 * symmetric: a wrong opus costs tokens, a wrong sonnet ships unreviewed work.
 *
 * Exports:
 *   resolveFromParts(content, sidecarEntry) → { model, reason, stale }
 *   resolvePhaseModel(planDir, phaseFile)   → same, performing the two reads
 */

const fs = require('fs');
const path = require('path');
const { parseFrontmatter, bodyHash } = require('./frontmatter-utils.cjs');

const SIDECAR = '.plan-profile.json';
/**
 * The models a phase file may declare. This set is the roster: `plan-profile.cjs` imports it
 * so a written override and an accepted one can never be different lists.
 *
 * It is exactly the Agent tool's `model` enum — `haiku | sonnet | opus | fable` — so every
 * grade reaches a spawned `developer` as a plain argument. A full model id (e.g.
 * `claude-opus-4-8`) is rejected by that enum with `InputValidationError`, which is why no
 * version-pinned tier is on the roster.
 */
const VALID_MODELS = new Set(['haiku', 'sonnet', 'opus', 'fable']);

/** How each roster entry reaches a spawned `developer`: the alias itself. */
const MODEL_PARAM = {
  haiku: 'haiku',
  sonnet: 'sonnet',
  opus: 'opus',
  fable: 'fable',
};

/** The `model=` argument for a spawn; an unknown grade gets the fail-safe's. */
function spawnParam(model) {
  return Object.prototype.hasOwnProperty.call(MODEL_PARAM, model) ? MODEL_PARAM[model] : MODEL_PARAM[FAIL_SAFE];
}

/**
 * Where an unprovable grade lands. Note this sits BELOW the `high` tier (fable) — so a `high`
 * phase edited after grading resolves *down*, not up. That is deliberate: the fail-safe fires
 * on the common cases (never profiled, hand-edited, `--fast`), and routing all of those to the
 * most expensive tier would cost more than the risk it removes. Read it as "good enough when
 * unsure", not "strongest available".
 */
const FAIL_SAFE = 'opus';

/**
 * Resolve from already-read parts. Pure.
 *
 * @param {string} content - full phase-file text
 * @param {object|null} sidecarEntry - the phase's entry in .plan-profile.json
 * @returns {{ model: string, reason: string, stale: boolean }}
 */
function resolveFromParts(content, sidecarEntry) {
  const fm = parseFrontmatter(content);
  const declared = fm && typeof fm.model === 'string' ? fm.model.replace(/^["']|["']$/g, '') : null;

  if (!declared) {
    return { model: FAIL_SAFE, reason: 'no-grade — phase not profiled', stale: false };
  }
  if (!VALID_MODELS.has(declared)) {
    return { model: FAIL_SAFE, reason: `invalid-grade — model: ${declared}`, stale: false };
  }
  if (!sidecarEntry) {
    return { model: FAIL_SAFE, reason: 'no-profile — sidecar missing', stale: false };
  }
  if (!sidecarEntry.bodyHash || sidecarEntry.bodyHash !== bodyHash(content)) {
    return {
      model: FAIL_SAFE,
      reason: 'stale-profile — phase edited since grading',
      stale: true,
    };
  }

  const why = (fm.modelReason || sidecarEntry.reason || 'none').replace(/^["']|["']$/g, '');
  return { model: declared, reason: why, stale: false };
}

/**
 * Resolve for one phase file inside a plan directory.
 * A missing or unreadable sidecar resolves like an absent one — to opus.
 *
 * @param {string} planDir
 * @param {string} phaseFile - basename, e.g. "phase-03-webhook.md"
 */
function resolvePhaseModel(planDir, phaseFile) {
  const abs = path.join(planDir, phaseFile);
  let content;
  try {
    content = fs.readFileSync(abs, 'utf8');
  } catch {
    return { model: FAIL_SAFE, reason: 'unreadable-phase-file', stale: false };
  }

  let entry = null;
  try {
    const parsed = JSON.parse(fs.readFileSync(path.join(planDir, SIDECAR), 'utf8'));
    entry = (parsed && parsed.phases && parsed.phases[phaseFile]) || null;
  } catch {
    entry = null;
  }

  return resolveFromParts(content, entry);
}

module.exports = { resolveFromParts, resolvePhaseModel, VALID_MODELS, MODEL_PARAM, spawnParam };
