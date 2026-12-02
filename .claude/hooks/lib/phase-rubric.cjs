'use strict';

/**
 * phase-rubric.cjs
 *
 * Scores a plan phase across seven dimensions and turns the total into a model plus a
 * reasoning effort. Replaces "which risky word is in the file path" with "how much can go
 * wrong here, and can a revert undo it".
 *
 * Two ideas drive the shape of this file:
 *
 *   1. **A higher score does not buy Fable.** The ladder is haiku → sonnet → opus/medium →
 *      opus/high — four aliases, the only spellings the Agent tool's `model` enum accepts.
 *      Fable is a side branch taken only by phases that are both very expensive to get wrong
 *      AND needle-hunting in character — races, locks, leaks, the failures that leave no
 *      stack trace.
 *   2. **Tight constraints pull the score down.** A phase with a locked spec and a
 *      "must not change the return value" clause is an easy phase, however alarming its
 *      subject matter sounds.
 *
 * Dimensions A, D and F are read from the file's *structure* — paths, deletions, frontmatter —
 * by `phase-rubric-signals.cjs`. B, C, E and G need prose read and red-team reports
 * cross-referenced, so they arrive from the profiler agent; absent an agent pass they score 0
 * (C keeps only its structural floor), which under-scores rather than inventing a number.
 *
 * C moved to the agent after scoring wrong on half the phases of a real plan: it counted the
 * word "race" on a line that said "this is **not** a race", and counted `cooldown_minutes`,
 * a config key. Structure can be proven; prose has to be read.
 *
 * Exports: scorePhase, modelForScore, MODES
 */

const { scoreA, scoreCFloor, scoreD, scoreF } = require('./phase-rubric-signals.cjs');
const { extractFilePaths, RISK_PATTERNS } = require('./complexity-rules.cjs');

/**
 * Thresholds per cost posture. `economy` is the same rubric read one notch cheaper — it
 * does not change what a phase IS, only how much is spent before the evidence justifies it.
 *
 * Sonnet 5.5 sits within about two points of Opus 5.5 on most coding and agentic evals at
 * half the price, so it owns the ordinary middle of the scale. Opus earns its rate on wide,
 * multi-file reasoning — the evals where the gap is real — which is what scores 7 and up.
 * F=2 (no Test Spec) is the norm, so a 6 is still ordinary work.
 *
 * Fable is reserved for the extreme end: Opus 5.5 matches or beats it on aggregate
 * intelligence at well under half the price, so a phase needs both a near-maximal score and
 * the `C >= 2` needle-hunting gate below before Fable is worth paying for.
 */
const MODES = {
  balanced: { haikuMax: 1, sonnetMax: 6, mediumMax: 9, fableMin: 13 },
  economy: { haikuMax: 2, sonnetMax: 8, mediumMax: 11, fableMin: 15 },
};

const AGENT_DIMENSIONS = { B: [0, 3], C: [0, 3], E: [0, 3], G: [-3, 0] };

/** Clamp an agent-supplied dimension into its legal band; junk becomes 0, never a raise. */
function clampAgent(dimension, value) {
  const band = AGENT_DIMENSIONS[dimension];
  if (!band || typeof value !== 'number' || !Number.isFinite(value)) return 0;
  return Math.min(band[1], Math.max(band[0], Math.round(value)));
}

/** Does this phase touch code where Fable's cyber safeguard would route us to a weaker model? */
function isSecuritySensitive(content, agent) {
  if (agent && agent.securityCritical === true) return true;
  const files = extractFilePaths(content) || [];
  const security = RISK_PATTERNS.filter((p) => p.name === 'auth' || p.name === 'secrets');
  return files.some((f) => security.some((p) => p.re.test(f)));
}

/** Does this phase touch any file the Risk Triggers table names? */
function touchesRiskTrigger(content) {
  const files = extractFilePaths(content) || [];
  return files.some((f) => RISK_PATTERNS.some((p) => p.re.test(f)));
}

/**
 * Turn a total into a model and an effort.
 *
 * Fable requires BOTH a score past `mediumMax` and a needle-hunting character (C >= 2). The
 * second half is what keeps it an exception: a phase can be enormously expensive to get wrong
 * and still not want Fable — a `DROP COLUMN` is dangerous but not subtle, and a careful Opus
 * pass with a human gate serves it better than a model chosen for finding needles.
 *
 * A phase that clears the score but not the gate still returns `opus/high`. That effort is
 * not applied at spawn today, so it reads as intent rather than instruction — but it is the
 * honest record of what the rubric asked for, and it is what `complexityOf` reads.
 */
function modelForScore(total, { C = 0, mode = 'balanced', securitySensitive = false } = {}) {
  const t = MODES[mode] || MODES.balanced;

  if (total >= t.fableMin && C >= 2) {
    if (securitySensitive) {
      // Fable is Mythos plus a safeguard that hands cyber-adjacent work to an older model,
      // so paying Fable rates for security work buys a downgrade. Stay on opus.
      return { model: 'opus', reasoningEffort: 'high', why: 'fable-gate:declined-security-sensitive' };
    }
    return { model: 'fable', reasoningEffort: 'high', why: 'fable-gate:needle-hunt' };
  }

  if (total <= t.haikuMax) return { model: 'haiku', reasoningEffort: 'low', why: `score:${total}` };
  if (total <= t.sonnetMax) return { model: 'sonnet', reasoningEffort: 'medium', why: `score:${total}` };
  if (total <= t.mediumMax) return { model: 'opus', reasoningEffort: 'medium', why: `score:${total}` };
  return { model: 'opus', reasoningEffort: 'high', why: `score:${total}` };
}

/** The legacy low/medium/high vocabulary, read off the final pick so the two agree. */
function complexityOf(result) {
  if (!result.model) return 'high';
  if (result.model === 'haiku' || result.model === 'sonnet') return 'low';
  return result.reasoningEffort === 'high' ? 'high' : 'medium';
}

/**
 * Raise a result to at least `high` effort on opus, recording why.
 *
 * These gates do not fire on a score — they fire on a property of the work (a migration
 * nothing can revert, a file under `auth/`), so a cheap band never keeps a gated phase.
 */
function atLeastHigh(result, gate) {
  result.gates.push(gate);
  if (result.model === 'haiku' || result.model === 'sonnet') {
    result.model = 'opus';
    result.reasoningEffort = 'high';
  } else if (result.reasoningEffort !== 'high') {
    result.reasoningEffort = 'high';
  }
  return result;
}

/**
 * Score one phase file.
 *
 * @param {string} content - full phase-file text
 * @param {object} [agent] - profiler output: { B, E, G, securityCritical, evidence }
 * @param {object} [opts]  - { mode: 'balanced' | 'economy' }
 * @returns {{score, breakdown, model, reasoningEffort, complexity, gates, reason}}
 */
function scorePhase(content, agent = null, opts = {}) {
  const mode = MODES[opts.mode] ? opts.mode : 'balanced';

  const a = scoreA(content);
  const cFloor = scoreCFloor(content);
  const d = scoreD(content);
  const f = scoreF(content);
  const B = clampAgent('B', agent && agent.B);
  const E = clampAgent('E', agent && agent.E);
  const G = clampAgent('G', agent && agent.G);

  // C is the agent's to score, because deciding whether a phase does concurrent work means
  // reading. The structural floor stands under it: a phase editing a worker is concurrent
  // whatever the prose claims, so the agent may raise C but never drop it below the floor.
  const c = { score: Math.max(cFloor.score, clampAgent('C', agent && agent.C)) };

  const breakdown = { A: a.score, B, C: c.score, D: d.score, E, F: f.score, G };
  // G is the only negative dimension; a heavily constrained phase can net out below zero,
  // which carries no more information than zero does.
  const score = Math.max(0, a.score + B + c.score + d.score + E + f.score + G);

  const securitySensitive = isSecuritySensitive(content, agent);
  const picked = modelForScore(score, { C: c.score, mode, securitySensitive });
  const result = {
    score,
    breakdown,
    model: picked.model,
    reasoningEffort: picked.reasoningEffort,
    gates: [],
    reason: picked.why,
    evidence: { A: a.evidence, C: `floor ${cFloor.evidence}`, D: d.evidence, F: f.evidence },
    mode,
  };

  // --- floor rules: they only ever raise, and each states why in `gates` ----------------

  // A blocking unverified assumption is not a model problem. A bigger model asked the wrong
  // question is still asked the wrong question.
  if (B === 3) {
    result.gates.push('blocked:unverified-assumption');
    result.model = null;
    result.reasoningEffort = null;
    result.reason = 'blocked:B=3';
    return result;
  }

  if (a.score === 3) atLeastHigh(result, 'irreversible:human-review');
  if (securitySensitive && E >= 3) atLeastHigh(result, 'security-critical');
  // A locked spec can pull a risk-trigger phase (payments, migrations, public API…) down to
  // the bottom band; haiku is still too little for files a mistake in costs money or data.
  if (result.model === 'haiku' && touchesRiskTrigger(content)) {
    result.gates.push('risk-trigger:min-sonnet');
    result.model = 'sonnet';
    result.reasoningEffort = 'medium';
  }
  if (f.score === 3 && (result.model === 'haiku' || result.model === 'sonnet')) {
    result.gates.push('no-tests:min-medium');
    result.model = 'opus';
    result.reasoningEffort = 'medium';
  }
  // A visual audit or final sweep writes only markdown, so its structure scores as cheap docs
  // work — but its whole job is reading reference images precisely, which is opus territory.
  if (/^visual-review:\s*["']?true["']?\s*$/im.test(content) && (result.model === 'haiku' || result.model === 'sonnet')) {
    result.gates.push('visual-review:min-opus');
    result.model = 'opus';
    result.reasoningEffort = 'medium';
  }

  // Kept so `phase-model-resolver` and every existing consumer keep reading one vocabulary.
  // Derived from the FINAL pick rather than the raw score, so a phase raised by a floor rule
  // never reports `medium` next to an opus/high model.
  result.complexity = complexityOf(result);
  return result;
}

module.exports = { scorePhase, modelForScore, MODES };
