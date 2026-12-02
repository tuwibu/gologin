'use strict';

/**
 * phase-rubric-signals.cjs
 *
 * The rubric dimensions a machine can prove from a phase file's STRUCTURE: A, D, F — plus a
 * floor for C.
 *
 * B (open decisions), C (concurrency), E (plan trust) and G (tight constraints) are scored by
 * the profiler agent. Scoring them means reading prose and cross-referencing red-team reports,
 * and a regex that guesses would launder a guess into a number.
 *
 * C used to live here in full and was wrong on half the phases of a real plan — it scored the
 * maximum on a line reading "this is **not** a race", and scored the config key
 * `cooldown_minutes` as coordination. What survives is the part that is structure rather than
 * vocabulary: which modules the phase edits.
 *
 * Every scorer returns 0-3 and an `evidence` string naming what it matched, so a score can
 * be argued with rather than merely trusted.
 *
 * Exports: scoreA, scoreCFloor, scoreD, scoreF
 */

const { section, extractFilePaths, surfaceOf } = require('./complexity-rules.cjs');

/** First pattern whose regex hits, or null. Patterns are ordered high-score first. */
function firstHit(text, patterns) {
  for (const p of patterns) {
    const m = String(text).match(p.re);
    if (m) return { ...p, matched: m[0] };
  }
  return null;
}

/**
 * Does this phase only touch documentation?
 *
 * Matters because C and D read keywords out of the phase's prose, and a documentation phase
 * has to *describe* the dangerous things the system does — races, locks, external contracts.
 * Writing about a race is not working on one. Observed live: a phase whose entire file list
 * was two `.md` files scored C=3 and D=3 and cleared the Fable gate.
 */
function isDocsOnly(content) {
  const files = extractFilePaths(content) || [];
  if (files.length === 0) return false;
  return files.every((f) => /\.(md|mdx|txt|rst)$/i.test(f) || /(^|\/)docs?\//i.test(f));
}

/** The `## Related Code Files` lines that declare a deletion. */
function deletedPaths(content) {
  const block = section(content, /related\s+code\s+files/i) || '';
  return block
    .split(/\r?\n/)
    .filter((l) => /^\s*[-*]?\s*delete\s*:/i.test(l) || /^\s*delete\s*:/i.test(l))
    .join('\n');
}

/**
 * A — cannot be rolled back with code (0-3).
 *
 * The question is not "is this hard" but "if it goes wrong, does `git revert` fix it".
 * Anything that has already written to production data does not come back with a revert.
 */
function scoreA(content) {
  const files = (extractFilePaths(content) || []).join('\n');
  const haystack = `${content}\n${files}`;
  const deletes = deletedPaths(content);

  const hit = firstHit(haystack, [
    { score: 3, name: 'drop-column', re: /\bDROP\s+(COLUMN|TABLE|CONSTRAINT)\b/i },
    { score: 3, name: 'destructive-cleanup', re: /\b(xo[áa]\s+(file|d[ữu]\s+li[ệe]u)|purge|truncate|rm\s+-rf)\b/i },
    { score: 2, name: 'backfill', re: /\b(backfill|migrate\s+d[ữu]\s+li[ệe]u|data\s+migration|dual-write)\b/i },
    { score: 2, name: 'writes-production-rows', re: /\b(UPDATE\s+\w+\s+SET|m[ảa]nh?\s*d[ấa]u\s+row|mark\w*\s+rows?)\b/i },
  ]);
  if (hit) return { score: hit.score, evidence: `${hit.name}:${hit.matched.trim().slice(0, 40)}` };

  // A declared deletion is one-way even when the wording is mild.
  if (/\S/.test(deletes)) return { score: 3, evidence: 'deletes-files' };

  // A migration touches the production schema whatever verb the file list used to introduce
  // it. Creating a unique index is "additive" right up until it fails on rows that already
  // violate it, and the half-applied state is not something a revert reaches.
  if (/(^|\/)migrations?\//i.test(files) || /\.sql\b/i.test(files)) {
    return { score: 2, evidence: 'production-migration' };
  }

  // Purely additive work reverts cleanly; anything else changes runtime behaviour.
  if (/\b(ch[ỉi]\s+TH[ÊE]M|purely\s+additive|additive\s+only|only\s+adds?)\b/i.test(content)) {
    return { score: 0, evidence: 'additive-only' };
  }
  const modifies = /^\s*[-*]?\s*modify\s*:/im.test(section(content, /related\s+code\s+files/i) || '');
  return modifies
    ? { score: 1, evidence: 'modifies-runtime-behaviour' }
    : { score: 0, evidence: 'no-modifications-declared' };
}

/** Modules whose very existence implies more than one thing happening at a time. */
const CONCURRENT_MODULE = /(^|[/\-_.])(worker|workers|queue|queues|job|jobs|cron|scheduler|dispatch|dispatcher|lock|locks|mutex|semaphore|concurren\w*)([/\-_.]|$)/i;

/**
 * C — concurrency and state: the FLOOR only, from structure.
 *
 * C used to be scored by counting keywords in the phase's prose, and it was wrong half the
 * time on a real plan. It scored 3 on a line reading "this is **not** a race", and 2 on the
 * config key `cooldown_minutes`. No regex distinguishes a word that names the work from a
 * word that denies it or from a word that is simply an identifier.
 *
 * So the real value now comes from the profiler agent, which reads. What stays here is a
 * floor the agent may not go below: a phase that edits a worker or a queue is doing
 * concurrent work whatever the prose says about it.
 *
 * C matters more than the other dimensions because it is the Fable gate — a false positive
 * here sends a phase to the most expensive model for no reason anyone can reconstruct.
 */
function scoreCFloor(content) {
  if (isDocsOnly(content)) return { score: 0, evidence: 'documentation-only' };

  const files = extractFilePaths(content) || [];
  const hit = files.find((f) => CONCURRENT_MODULE.test(f));
  return hit
    ? { score: 2, evidence: `concurrent-module:${hit.split('/').pop()}` }
    : { score: 0, evidence: 'no-structural-signal' };
}

/** Distinct repository roots named in the file list — a cross-repo phase reads two of these. */
function repoRoots(files) {
  const roots = new Set();
  for (const f of files) {
    const head = f.split('/').filter(Boolean)[0];
    // Only a top segment that looks like a repo name counts; src/ and prisma/ are in-repo.
    if (head && /-(api|service|web|app|worker)$/.test(head)) roots.add(head);
  }
  return roots;
}

/**
 * D — blast radius (0-3): repos × surfaces × whether anything outside must ship with it.
 */
function scoreD(content) {
  const files = extractFilePaths(content) || [];
  if (files.length === 0) return { score: 3, evidence: 'no-file-list' };

  // A document describing a cross-repo contract does not have a cross-repo blast radius.
  // Wrong docs mislead a reader; wrong code breaks a caller. Cap rather than zero, because
  // a doc nobody updates still costs something.
  if (isDocsOnly(content)) return { score: Math.min(1, files.length), evidence: 'documentation-only' };

  const repos = repoRoots(files);
  if (repos.size >= 2) return { score: 3, evidence: `repos:${[...repos].join('+')}` };

  if (/\b(response\.?dto|envelope|public\s+api|third-party|Go\s+fleet|external\s+consumer|contract\s+ra\s+ngo[àa]i)\b/i.test(content)) {
    return { score: 3, evidence: 'external-contract' };
  }

  const surfaces = new Set(files.map(surfaceOf));
  if (surfaces.size >= 2) return { score: 2, evidence: `surfaces:${surfaces.size}` };
  if (files.length > 1) return { score: 1, evidence: `one-module:${files.length}f` };
  return { score: 0, evidence: 'single-file' };
}

/**
 * F — how quietly this can be wrong (0-3).
 *
 * `test-strategy: none` is the worst case and scores the maximum on its own: a phase with
 * no net beneath it fails without anyone finding out.
 */
function scoreF(content) {
  if (/^test-strategy:\s*["']?none["']?\s*$/im.test(content)) {
    return { score: 3, evidence: 'test-strategy:none' };
  }
  const hasSpec = section(content, /test\s+spec/i) !== null;
  const leaky = /\b(fallback|dual-write|dual-read|silent|nu[ốo]t\s+l[ỗo]i|swallow)\b/i.test(content);

  if (hasSpec) return leaky ? { score: 1, evidence: 'spec+leaky-path' } : { score: 0, evidence: 'test-spec-present' };
  return leaky ? { score: 2, evidence: 'no-spec+leaky-path' } : { score: 2, evidence: 'no-test-spec' };
}

module.exports = { scoreA, scoreCFloor, scoreD, scoreF };
