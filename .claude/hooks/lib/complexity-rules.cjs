'use strict';

/**
 * complexity-rules.cjs
 *
 * Deterministic complexity floor for a plan phase, derived from the phase file alone.
 * Pure functions, no I/O — the profiler agent and cook both read through this so the
 * two can never disagree about what a phase is worth.
 *
 * The floor is a FLOOR: a profiler agent may raise a grade and may never lower one.
 * That asymmetry matches the cost asymmetry — under-grading ships weak code, while
 * over-grading only costs tokens.
 *
 * Signals come from rules already agreed elsewhere, not a new taxonomy:
 *   - risk categories mirror the Risk Triggers table in cook/references/review-cycle.md
 *   - EXTRACT-SHARED comes from .claude/rules/reuse-first.md
 *
 * Exports:
 *   gradeFromPhaseFile(content) → { grade, hits, files }
 *   RISK_PATTERNS               → tunable pattern list
 */

/**
 * Path-shaped risk categories. Tuned here, never inline in an agent prompt.
 * Over-firing is the safe direction: a false `high` costs tokens, a false `low`
 * ships unreviewed work on the cheaper model.
 */
const RISK_PATTERNS = [
  { name: 'auth', re: /(^|\/)(auth|authn|authz|login|session|oauth|jwt|password|credential)/i },
  { name: 'secrets', re: /(^|\/)(secret|token|apikey|api-key|vault|keystore)/i },
  { name: 'payments', re: /(^|\/)(payment|billing|invoice|checkout|stripe|paddle|subscription|charge)/i },
  { name: 'db-migration', re: /(^|\/)(migration|migrate|schema)|\.sql$/i },
  { name: 'public-api', re: /(^|\/)(api|routes?|controllers?|handlers?|endpoints?)(\/|$)/i },
  { name: 'ci-deploy', re: /(^|\/)(\.github|\.gitlab-ci|ci|cd|deploy|release|k8s|helm|Dockerfile)(\/|$|\.)/i },
];

const FILE_COUNT_MEDIUM = 5;
const SURFACE_COUNT_MEDIUM = 2;

/** Hard ceiling on code files in one phase. Unlike FILE_COUNT_MEDIUM it does not grade — it warns. */
const PHASE_FILE_LIMIT = 8;

/** Files that do not count toward PHASE_FILE_LIMIT: docs, tests, config. */
const NON_CODE_FILE_RE =
  /\.(md|mdx|txt|json|ya?ml|toml|ini|env|lock)$|(^|\/)\.env|\.config\.[a-z]+$|\.(test|spec)\.[a-z]+$|(^|\/)(__tests__|tests?)(\/|$)|_test\.[a-z]+$/i;

/** Pull the body of a `## Heading` section, stopping at the next `##` or EOF. */
function section(content, headingRe) {
  const lines = String(content).split(/\r?\n/);
  let start = -1;
  for (let i = 0; i < lines.length; i++) {
    if (/^#{2,3}\s/.test(lines[i]) && headingRe.test(lines[i])) { start = i + 1; break; }
  }
  if (start === -1) return null;
  const out = [];
  for (let i = start; i < lines.length; i++) {
    if (/^#{2,3}\s/.test(lines[i])) break;
    out.push(lines[i]);
  }
  return out.join('\n');
}

/**
 * File paths the phase declares it will touch.
 * Only backtick-quoted, path-shaped tokens inside the Related Code Files section
 * count — a path mentioned in prose elsewhere is context, not a touched file.
 */
function extractFilePaths(content) {
  const block = section(content, /related\s+code\s+files/i);
  if (block === null) return null;
  const paths = [];
  const re = /`([^`\s]+)`/g;
  let m;
  while ((m = re.exec(block)) !== null) {
    const token = m[1];
    if (token.includes('/') || /\.[a-z0-9]+$/i.test(token)) paths.push(token);
  }
  return paths;
}

/**
 * Distinct code files a phase declares — Related Code Files minus docs, tests and config.
 * Returns 0 when the phase has no readable file list.
 */
function countCodeFiles(content) {
  const files = extractFilePaths(content) || [];
  return new Set(files.filter((f) => !NON_CODE_FILE_RE.test(f))).size;
}

/** The reuse verdict recorded by reuse-scout, if the phase carries one. */
function extractReuseVerdict(content) {
  const block = section(content, /reuse\s+strategy/i);
  if (!block) return null;
  const m = block.match(/\b(REUSE-AS-IS|REUSE-EXTEND|EXTRACT-SHARED|FORK-NEW)\b/);
  return m ? m[1] : null;
}

/**
 * Coarse "area of the codebase" key: the first two segments of the path's directory.
 * Two files under src/util are one surface; web/app and server/svc are two.
 */
function surfaceOf(filePath) {
  const parts = filePath.split('/').filter(Boolean);
  parts.pop(); // drop the filename
  if (parts.length === 0) return '(root)';
  return parts.slice(0, 2).join('/');
}

/**
 * Grade a phase file.
 *
 * high   — a risk-trigger path, an EXTRACT-SHARED verdict, or an unreadable file list
 * medium — many files, or work spanning several surfaces
 * low    — a handful of files on one surface
 *
 * An unreadable or absent file list grades `high`: not knowing what a phase touches
 * is not evidence that it touches little.
 *
 * @param {string} content - full phase-file text
 * @returns {{ grade: 'low'|'medium'|'high', hits: string[], files: string[] }}
 */
function gradeFromPhaseFile(content) {
  const files = extractFilePaths(content);
  const hits = [];

  if (files === null || files.length === 0) {
    return { grade: 'high', hits: ['unknown:no-file-list'], files: [] };
  }

  for (const file of files) {
    for (const pattern of RISK_PATTERNS) {
      if (pattern.re.test(file)) hits.push(`risk-trigger:${pattern.name}`);
    }
  }

  if (extractReuseVerdict(content) === 'EXTRACT-SHARED') hits.push('reuse:EXTRACT-SHARED');

  if (hits.length > 0) {
    return { grade: 'high', hits: [...new Set(hits)], files };
  }

  const surfaces = new Set(files.map(surfaceOf));
  if (files.length >= FILE_COUNT_MEDIUM) hits.push(`files:${files.length}`);
  if (surfaces.size >= SURFACE_COUNT_MEDIUM) hits.push(`surfaces:${surfaces.size}`);

  return { grade: hits.length > 0 ? 'medium' : 'low', hits, files };
}

const GRADE_ORDER = { low: 0, medium: 1, high: 2 };

/**
 * Merge a profiler agent's opinion with the rule floor.
 *
 * The raise-only constraint is enforced HERE, in code, rather than trusted to the
 * agent's prompt: a proposal at or below the floor is discarded, and a raise without
 * a stated reason is discarded too, because an unexplained escalation cannot be
 * reviewed later.
 *
 * @param {{grade: string, hits: string[], files: string[]}} ruleResult
 * @param {string} [agentGrade]
 * @param {string} [agentReason]
 * @returns {{ grade: string, hits: string[], files: string[], raisedBy: string|null }}
 */
function mergeAgentGrade(ruleResult, agentGrade, agentReason) {
  const base = { ...ruleResult, raisedBy: null };
  if (!agentGrade || !(agentGrade in GRADE_ORDER)) return base;
  if (GRADE_ORDER[agentGrade] <= GRADE_ORDER[ruleResult.grade]) return base;
  const reason = String(agentReason || '').trim();
  if (!reason) return base;
  return {
    ...ruleResult,
    grade: agentGrade,
    hits: [...ruleResult.hits, `agent:${reason}`],
    raisedBy: reason,
  };
}

/**
 * Grade → model. This map is the tuning surface for what a phase costs; change it here
 * rather than at any call site, so plan-time grading and cook-time spawning cannot diverge.
 *
 * The roster is deliberately three models. Haiku is excluded: it is pinned to the mechanical
 * agents in `.claude/rules/model-escalation.md`, and phase implementation is not that job.
 */
const GRADE_MODEL = { low: 'sonnet', medium: 'opus', high: 'fable' };

/** Grade → model. An unrecognised grade degrades to the cheapest tier rather than throwing. */
function modelForGrade(grade) {
  return GRADE_MODEL[grade] || 'sonnet';
}

module.exports = {
  gradeFromPhaseFile,
  mergeAgentGrade,
  modelForGrade,
  GRADE_MODEL,
  RISK_PATTERNS,
  PHASE_FILE_LIMIT,
  countCodeFiles,
  // Shared with phase-rubric-signals.cjs so the two scorers read a phase file the same way.
  section,
  extractFilePaths,
  extractReuseVerdict,
  surfaceOf,
};
