'use strict';

/**
 * plan-digest.cjs — render a plan's phases as one human-readable block.
 *
 * The numbers a reader needs are split across two places: the model, the reasoning effort
 * and the time estimate live in each phase file's frontmatter, while the score breakdown,
 * the gates and the staleness hash live in `.plan-profile.json`. `show` dumps the sidecar
 * raw and `spawn-plan` prints only what cook needs to spawn — neither answers "what is this
 * plan going to do, how long, on which model, and why that model".
 *
 * This module joins the two and formats them. It is read-only by construction: it takes
 * `fs`/`path` and returns a string, so no caller can accidentally make reading a plan
 * rewrite it.
 */

const {
  parseFrontmatter,
  bodyHash,
} = require('./frontmatter-utils.cjs');
const {
  readVerification,
  requiresVerification,
  readSidecarPhases,
} = require('./phase-verification.cjs');

const DIM_ORDER = ['A', 'B', 'C', 'D', 'E', 'F', 'G'];
const OVERVIEW_MAX = 240;

/** Frontmatter values round-trip verbatim, so a written `"x"` reads back with its quotes. */
function unquote(value) {
  return typeof value === 'string' ? value.replace(/^["']|["']$/g, '').trim() : '';
}

function orDash(value) {
  const v = unquote(value);
  return v && v !== '[]' ? v : '—';
}

/** `[a, b]` → `a, b`; `[]` → `—`. Dependencies are a flat inline list in these files. */
function formatList(value) {
  const v = unquote(value).replace(/^\[|\]$/g, '').trim();
  return v || '—';
}

/**
 * First prose of a named section, collapsed to one line.
 *
 * The reader wants "what does this phase do" in a sentence. Implementation steps are the
 * caller's job to narrate — this is the grounding text, not the explanation.
 */
function readSection(content, heading) {
  const re = new RegExp(`^##+\\s*${heading}\\b[^\\n]*$`, 'im');
  const m = re.exec(content);
  if (!m) return '';
  const after = content.slice(m.index + m[0].length);
  const next = /^##+\s/m.exec(after);
  const body = (next ? after.slice(0, next.index) : after).trim();
  const flat = body.replace(/\s+/g, ' ').trim();
  return flat.length > OVERVIEW_MAX ? `${flat.slice(0, OVERVIEW_MAX - 1)}…` : flat;
}

function formatDims(breakdown) {
  if (!breakdown || typeof breakdown !== 'object') return '';
  const parts = DIM_ORDER.filter((d) => typeof breakdown[d] === 'number').map(
    (d) => `${d}${breakdown[d]}`
  );
  return parts.join(' ');
}

function listPhaseFiles(fs, planDir) {
  if (!fs.existsSync(planDir)) return [];
  return fs
    .readdirSync(planDir)
    .filter((f) => /^phase-\d+.*\.md$/i.test(f))
    .sort();
}

function readSidecarMeta(fs, path, planDir) {
  try {
    const parsed = JSON.parse(fs.readFileSync(path.join(planDir, '.plan-profile.json'), 'utf8'));
    return { mode: parsed && parsed.mode, profiledAt: parsed && parsed.profiledAt };
  } catch {
    return { mode: null, profiledAt: null };
  }
}

/**
 * Build one phase's lines.
 *
 * An unprofiled phase is reported as such rather than blank: cook falls back to opus/high
 * for it, and a reader deciding whether to cook needs to know that is a fail-safe and not a
 * grade someone chose.
 */
function renderPhase(file, content, entry) {
  const fm = parseFrontmatter(content) || {};
  const num = (file.match(/^phase-(\d+)/i) || [])[1] || '??';
  const title = unquote(fm.title) || file.replace(/\.md$/i, '');

  const declared = unquote(fm.model);
  const model = declared || 'opus';
  const effort = unquote(fm.reasoningEffort) || (declared ? 'medium' : 'high');
  const score = unquote(fm.score) || (entry && entry.score !== undefined ? String(entry.score) : '—');
  const reason = unquote(fm.modelReason) || (entry && entry.reason) || '—';

  const lines = [];
  lines.push(`${num}  ${file} — ${title}`);
  lines.push(
    `    status ${orDash(fm.status)} · priority ${orDash(fm.priority)} · thời gian ${orDash(fm.effort)} · phụ thuộc ${formatList(fm.dependencies)}`
  );
  lines.push(
    `    model ${model}/${effort} · score ${score}${declared ? '' : '  ← chưa profile, đây là fail-safe của cook'}`
  );
  lines.push(`    lý do ${reason}`);

  const dims = formatDims(entry && entry.breakdown);
  if (dims) lines.push(`    chiều ${dims}`);

  const verify = readVerification(content);
  const mustVerify = requiresVerification(entry);
  if (verify.command) lines.push(`    kiểm  ${verify.command}`);
  else if (verify.none) lines.push('    kiểm  none possible — xem phase để biết lý do');
  else if (mustVerify) lines.push(`    kiểm  THIẾU — F=${entry.breakdown.F} nhưng phase không khai báo`);
  else lines.push('    kiểm  không khai báo (không bắt buộc)');

  if (entry && entry.bodyHash && entry.bodyHash !== bodyHash(content)) {
    lines.push('    ⚠ nội dung phase đã sửa sau lần chấm điểm gần nhất — score có thể lỗi thời');
  }

  const overview = readSection(content, 'Overview');
  if (overview) lines.push(`    làm gì ${overview}`);

  return lines;
}

/**
 * @param {object} deps - `{ fs, path }`
 * @param {string} planDir
 * @returns {string} the rendered digest, ending in a newline
 */
function renderDigest({ fs, path }, planDir) {
  const files = listPhaseFiles(fs, planDir);
  if (files.length === 0) return 'no-phase-files\n';

  const entries = readSidecarPhases(fs, path, planDir);
  const meta = readSidecarMeta(fs, path, planDir);

  const out = [];
  const scored = meta.profiledAt
    ? `chấm điểm: ${meta.mode || 'balanced'} @ ${meta.profiledAt}`
    : 'chấm điểm: chưa chạy profile';
  out.push(`Plan digest — ${path.basename(planDir)}`);
  out.push(`  ${files.length} phase · ${scored}`);

  const tally = {};
  const blocks = [];
  for (const file of files) {
    const content = fs.readFileSync(path.join(planDir, file), 'utf8');
    const fm = parseFrontmatter(content) || {};
    const declared = unquote(fm.model);
    const key = `${declared || 'opus'}/${unquote(fm.reasoningEffort) || (declared ? 'medium' : 'high')}`;
    tally[key] = (tally[key] || 0) + 1;
    blocks.push(renderPhase(file, content, entries[file]));
  }
  out.push(`  ${Object.entries(tally).map(([k, n]) => `${k}×${n}`).join('  ')}`);
  out.push('');

  for (const block of blocks) {
    out.push(...block);
    out.push('');
  }

  out.push('Đổi model: plan-profile.cjs set-model <plan-dir> <phase-file> <model>');
  return `${out.join('\n')}\n`;
}

module.exports = { renderDigest };
