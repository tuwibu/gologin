'use strict';

/**
 * decision-visibility-checker.cjs
 *
 * Pure classification and visibility-check functions for the decision-visibility gate.
 * No I/O here — all logic is unit-testable without stdin/file plumbing.
 *
 * Gate principle: when an AI presents named alternatives (Phương án A / Option B / Plan C)
 * inside AskUserQuestion without first printing them as visible markdown, the user is asked
 * to choose between things they cannot see. This checker detects that pattern and surfaces
 * the missing context so the AI must describe options before showing the popup.
 *
 * Exports:
 *   classifyQuestions(questions)         → { gate: boolean, reason: string }
 *   checkVisibility(mode, text, qs)      → { pass: boolean, missingLabels: string[] }
 *   formatBlockMessage(missingLabels)    → string
 *
 * checkVisibility design — `description` is the single source of visibility:
 *   An option passes only when its `description` is a string of >= 40 chars.
 *
 *   Two former pass-paths were removed because both let invisible ballots through
 *   on the VSCode extension harness:
 *     - `preview` non-empty: the VSCode popup does not render `preview` at all, so
 *       an option whose explanation lived only there showed the user a bare label.
 *     - transcript name-part match: assistant text emitted mid-turn IS persisted to
 *       the transcript but is never rendered in that harness, so the fallback was
 *       verifying text the user could not have read.
 *
 *   `preview` remains useful as a richer rendering where a harness supports it —
 *   it is simply no longer sufficient on its own.
 */

// ---------------------------------------------------------------------------
// Classification helpers
// ---------------------------------------------------------------------------

/**
 * Named-alternative pattern: labels like "Phương án A", "Phương án 1", "Plan B",
 * "Approach C", "Design X", or any label containing em-dash (—).
 * These are the decision-prompt signals that require prior visible explanation.
 * English "option N" / "plan N" (numbered) are excluded: that style is how
 * clarifying questions enumerate choices ("option 1: src/api/users.ts") and
 * gating them produces false blocks; real numbered design ballots carry an
 * em-dash or rich descriptions, which the other signals still catch.
 * "(Recommended)" alone is NOT a signal: the AskUserQuestion tool convention
 * appends it to the suggested option of ANY question — including plain
 * clarifying questions — so treating it as a design-ballot marker gates
 * ordinary prompts like "BPM nhập tay (Recommended)".
 */
const NAMED_ALTERNATIVE_RE = /^(phương án|approach|option(?!\s+\d)|plan(?!\s+\d)|design)\s+\S/i;

/**
 * Workflow-chain pattern: labels that are self-describing navigation actions,
 * never named design alternatives. Exempt from the gate.
 */
const CHAIN_LABEL_RE = /^(proceed to \/|skip to \/|stop here|cook now|write tests first|end session|continue|cancel|yes\b|no\b)/i;

/**
 * Headers that identify known-exempt question types:
 * - "Next step": workflow chain navigation
 * - "File Access": privacy-block approval
 * - "Plan Dependency" / "Planning Operation": planner internal
 */
const EXEMPT_HEADERS = new Set(['Next step', 'File Access', 'Plan Dependency', 'Planning Operation']);

/**
 * Returns true when an option label signals a named alternative.
 * Signals: matches NAMED_ALTERNATIVE_RE or contains em-dash (—).
 *
 * @param {string} label
 * @returns {boolean}
 */
function isNamedAlternative(label) {
  if (typeof label !== 'string') return false;
  if (NAMED_ALTERNATIVE_RE.test(label)) return true;
  if (label.includes('—')) return true;
  return false;
}

/**
 * Returns true when EVERY option label matches the chain pattern.
 * A mix (some chain, some not) is not exempt — the named alternatives still need visibility.
 *
 * @param {Array<{label:string}>} options
 * @returns {boolean}
 */
function allChainLabels(options) {
  return options.every(o => CHAIN_LABEL_RE.test((o.label || '').trim()));
}

/**
 * Returns true for a "short confirm" pattern: exactly 2 options, both labels ≤ 25 chars,
 * neither contains an em-dash. These are binary yes/no prompts, not design decisions.
 *
 * @param {Array<{label:string}>} options
 * @returns {boolean}
 */
function isShortConfirm(options) {
  if (options.length !== 2) return false;
  return options.every(o => {
    const label = o.label || '';
    return label.length <= 25 && !label.includes('—');
  });
}

/**
 * Classify a flat list of questions (from tool_input.questions).
 * Returns { gate: false } when the questions are exempt or not decision prompts.
 * Returns { gate: true }  when at least one question contains named alternatives
 * that require prior visible explanation.
 *
 * A single question is a decision prompt when:
 *   (a) Any option label is a named alternative (has em-dash, or matches
 *       the phương án/approach/option/plan/design prefix pattern), OR
 *   (b) ≥3 options AND average description length > 40 chars (design-like ballot)
 *
 * Exempt (gate:false) when:
 *   - question.header is in EXEMPT_HEADERS
 *   - every option label matches CHAIN_LABEL_RE
 *   - exactly 2 options, both ≤25 chars, no em-dash (short confirm)
 *
 * @param {Array<object>} questions - AskUserQuestion tool_input.questions array
 * @returns {{ gate: boolean, reason: string }}
 */
function classifyQuestions(questions) {
  if (!Array.isArray(questions) || questions.length === 0) {
    return { gate: false, reason: 'no questions' };
  }

  for (const q of questions) {
    const header = q.header || '';
    const options = Array.isArray(q.options) ? q.options : [];

    // Exempt: known-safe header
    if (EXEMPT_HEADERS.has(header)) {
      continue;
    }

    // Exempt: all options are workflow chain labels
    if (options.length > 0 && allChainLabels(options)) {
      continue;
    }

    // Exempt: short confirm (2 options, both short, no em-dash)
    if (isShortConfirm(options)) {
      continue;
    }

    // Gate signal (a): any option is a named alternative
    const hasNamedAlternative = options.some(o => isNamedAlternative(o.label || ''));
    if (hasNamedAlternative) {
      return { gate: true, reason: 'named-alternative labels detected' };
    }

    // Gate signal (b): ≥3 options with long descriptions (design ballot)
    if (options.length >= 3) {
      const totalDescLen = options.reduce((sum, o) => sum + (o.description || '').length, 0);
      const avgDescLen = totalDescLen / options.length;
      if (avgDescLen > 40) {
        return { gate: true, reason: 'design-like ballot (≥3 options, avg desc >40 chars)' };
      }
    }
  }

  return { gate: false, reason: 'not a decision prompt or all questions exempt' };
}

// ---------------------------------------------------------------------------
// Visibility check helpers
// ---------------------------------------------------------------------------

/**
 * Returns true when an option describes itself well enough to be chosen.
 * Pass requires `description` >= 40 chars — no other field substitutes.
 *
 * `preview` deliberately does NOT pass on its own: the VSCode extension popup
 * renders `description` but not `preview`, so accepting preview alone shipped
 * ballots whose options read as bare labels.
 *
 * @param {{ description?: unknown }} opt
 * @returns {boolean}
 */
function passesByToolInput(opt) {
  // Note: the 40 here (per-option pass threshold) and the avgDescLen > 40 in
  // classifyQuestions signal (b) (ballot detection) are independent guard-rails
  // that coincidentally share a value. Changing one does NOT require changing
  // the other.
  return typeof opt.description === 'string' && opt.description.length >= 40;
}

/**
 * Check whether each named-alternative option is sufficiently described via its
 * own `description` field — the only channel guaranteed to render in every harness.
 *
 * Strict mode:
 *   Each named-alternative option passes only via passesByToolInput(opt)
 *   (description >= 40 chars). Options failing that go into missingLabels.
 *
 * Minimal mode:
 *   pass = (visibleText.trim().length >= 100) OR (every named-alternative option
 *   across all questions passes passesByToolInput).
 *   missingLabels stays [] in minimal mode (existing contract). The visibleText
 *   path is retained here on purpose: minimal is the explicit opt-out for projects
 *   that accept transcript-based visibility. Strict (the default) does not.
 *
 * Invalid mode: treated as strict.
 *
 * @param {string} mode - 'strict' | 'minimal' (anything else → 'strict')
 * @param {string} visibleText - Concatenated visible assistant text for this turn
 * @param {Array<object>} questions - AskUserQuestion tool_input.questions array
 * @returns {{ pass: boolean, missingLabels: string[] }}
 */
function checkVisibility(mode, visibleText, questions) {
  const resolvedMode = mode === 'minimal' ? 'minimal' : 'strict';

  if (resolvedMode === 'minimal') {
    // Primary: text length >= 100
    if ((visibleText || '').trim().length >= 100) {
      return { pass: true, missingLabels: [] };
    }
    // Secondary: all named-alternative options pass via tool_input
    const allQs = questions || [];
    const allNamedOpts = allQs.flatMap(q => (q.options || []).filter(o => isNamedAlternative(o.label || '')));
    if (allNamedOpts.length > 0 && allNamedOpts.every(o => passesByToolInput(o))) {
      return { pass: true, missingLabels: [] };
    }
    return { pass: false, missingLabels: [] };
  }

  // Strict mode: `description` is the only pass-path per named-alternative option
  const missingLabels = [];

  for (const q of (questions || [])) {
    for (const opt of (q.options || [])) {
      const label = opt.label || '';
      if (!isNamedAlternative(label)) continue; // skip non-named-alternative options

      if (passesByToolInput(opt)) continue;

      missingLabels.push(label);
    }
  }

  return { pass: missingLabels.length === 0, missingLabels };
}

// ---------------------------------------------------------------------------
// Block message
// ---------------------------------------------------------------------------

/**
 * Format the corrective stderr message when the gate blocks.
 * The message tells the AI exactly what to do to self-correct: put the explanation
 * into each option's `description`, then re-call AskUserQuestion.
 *
 * @param {string[]} missingLabels - Labels whose `description` was missing or too short
 * @returns {string}
 */
function formatBlockMessage(missingLabels) {
  const labelList = missingLabels.map(l => `  - ${l}`).join('\n');
  return [
    '[decision-visibility-gate] Options chưa được trình bày cho user.',
    'Rule: .claude/rules/decision-prompt-visibility.md',
    'Cách tự sửa (ĐỪNG retry nguyên si):',
    '  Thêm `description` >= 40 ký tự vào MỖI option bị thiếu bên dưới. Ví dụ:',
    '    { "label": "A — Example", "description": "Mô tả đủ dài >= 40 ký tự giải thích phương án A..." }',
    '  Mỗi description nên nêu: phương án đó LÀ GÌ + 1 trade-off chính.',
    '  Đánh dấu option bạn recommend bằng hậu tố "(Recommended)" trong label.',
    '',
    '  `description` là kênh DUY NHẤT được chấp nhận. Lý do:',
    '    - `preview` không render trên popup của VSCode extension → user thấy nhãn trần.',
    '    - Text giữa turn tuy có vào transcript nhưng harness đó không hiển thị cho user.',
    '  `preview` vẫn dùng được để bổ sung, nhưng KHÔNG thay thế được `description`.',
    '',
    '  Sau khi sửa xong, gọi lại AskUserQuestion với CÙNG các options.',
    `Missing labels:\n${labelList}`,
  ].join('\n');
}

module.exports = { classifyQuestions, checkVisibility, formatBlockMessage };
