'use strict';

/**
 * Reads the `## Verification` block out of a phase file.
 *
 * A phase whose output nothing checks is a phase that can be wrong for free. Cook already
 * gates on compilation, and `/test` covers code that has tests — but a phase that produces
 * analysis, documentation, a migration that will not run until production, or a decision
 * write-up passes both of those without anything having looked at it. Measured on a real
 * three-phase run: 866 lines and 301 `file:line` citations shipped, `code-reviewer` was
 * correctly skipped as low-risk, and not one citation was checked by anything. They happened
 * to be right. Nothing in the pipeline would have said so if they were not.
 *
 * So the phase declares its own check, as a command that exits non-zero when the work is
 * wrong. Dimension F of the rubric — how quietly this can be wrong — decides when that is
 * mandatory.
 *
 * This module only reads and classifies. Whether a missing block is worth complaining about
 * is the caller's decision: `plan-profile spawn-plan` puts it in front of cook before it
 * starts, `cook-state update` says so afterwards.
 */

/** F at or above this means a wrong answer would not announce itself. */
const SILENT_FAILURE_MIN = 2;

const HEADING = /^##+\s*Verification\b[^\n]*$/im;
const FENCE = /```(?:bash|sh|shell|console)?\s*\n([\s\S]*?)```/;
const NONE = /\bnone\s+possible\b/i;

/**
 * @param {string} content - the phase file, frontmatter and all
 * @returns {{declared: boolean, command: string|null, none: string|null, raw: string}}
 *   `declared` - a `## Verification` heading is present
 *   `command`  - the first fenced command inside it, joined to one line, or null
 *   `none`     - the stated reason no mechanical check is possible, or null
 */
function readVerification(content) {
  const empty = { declared: false, command: null, none: null, raw: '' };
  if (typeof content !== 'string') return empty;

  const m = HEADING.exec(content);
  if (!m) return empty;

  // The section runs to the next heading of the same or higher level, or to the end.
  const after = content.slice(m.index + m[0].length);
  const next = /^##+\s/m.exec(after);
  const raw = (next ? after.slice(0, next.index) : after).trim();

  if (NONE.test(raw)) {
    return { declared: true, command: null, none: raw.replace(/\s+/g, ' ').slice(0, 300), raw };
  }

  const fenced = FENCE.exec(raw);
  const command = fenced
    ? fenced[1]
        .split('\n')
        .map((l) => l.trim())
        .filter((l) => l && !l.startsWith('#'))
        .join(' && ') || null
    : null;

  return { declared: true, command, none: null, raw };
}

/**
 * Does this phase have to declare a verification?
 *
 * Reads F from the profile sidecar rather than from the phase text, because F is scored from
 * file structure and a phase cannot talk its way out of it. An unprofiled phase returns false:
 * it has no F, and inventing one would make every hand-written phase look non-compliant.
 *
 * @param {object|null|undefined} sidecarEntry - `.plan-profile.json` → `phases[<file>]`
 */
function requiresVerification(sidecarEntry) {
  const f = sidecarEntry && sidecarEntry.breakdown && sidecarEntry.breakdown.F;
  return typeof f === 'number' && f >= SILENT_FAILURE_MIN;
}

/** Read `phases` out of a plan's profile sidecar. Returns {} when there is no usable one. */
function readSidecarPhases(fs, path, planDir) {
  try {
    const parsed = JSON.parse(fs.readFileSync(path.join(planDir, '.plan-profile.json'), 'utf8'));
    return (parsed && parsed.phases) || {};
  } catch {
    return {};
  }
}

module.exports = { readVerification, requiresVerification, readSidecarPhases, SILENT_FAILURE_MIN };
