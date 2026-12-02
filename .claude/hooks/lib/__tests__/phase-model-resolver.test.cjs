'use strict';

/**
 * Tests for phase-model-resolver.cjs
 * Run: node --test .claude/hooks/lib/__tests__/phase-model-resolver.test.cjs
 *
 * Every branch that cannot prove a grade must land on opus. Under-running a risky
 * phase on the cheap model is the failure this resolver exists to prevent, so the
 * fail-safe cases matter more than the happy path.
 */

const { test } = require('node:test');
const assert = require('node:assert');
const { resolveFromParts, spawnParam, VALID_MODELS } = require('../phase-model-resolver.cjs');
const { bodyHash } = require('../frontmatter-utils.cjs');

const BODY = '\n# Phase\n\n## Related Code Files\n\n- `src/util/a.ts`\n';

function phaseFile(fields) {
  const fm = Object.entries(fields)
    .map(([k, v]) => `${k}: ${v}`)
    .join('\n');
  return `---\nphase: 1\n${fm}\n---\n${BODY}`;
}

/** A sidecar entry that matches the given content. */
function entryFor(content, extra = {}) {
  return { complexity: 'low', model: 'sonnet', reason: 'none', bodyHash: bodyHash(content), ...extra };
}

// --- happy paths ----------------------------------------------------------

test('well-formed low grade resolves to sonnet', () => {
  const content = phaseFile({ complexity: 'low', model: 'sonnet' });
  const r = resolveFromParts(content, entryFor(content));
  assert.equal(r.model, 'sonnet');
  assert.equal(r.stale, false);
});

test('well-formed high grade resolves to opus', () => {
  const content = phaseFile({ complexity: 'high', model: 'opus' });
  const r = resolveFromParts(content, entryFor(content, { complexity: 'high', model: 'opus' }));
  assert.equal(r.model, 'opus');
  assert.equal(r.stale, false);
});

test('well-formed fable grade resolves to fable', () => {
  const content = phaseFile({ complexity: 'high', model: 'fable' });
  const r = resolveFromParts(content, entryFor(content, { complexity: 'high', model: 'fable' }));
  assert.equal(r.model, 'fable');
  assert.equal(r.stale, false);
});

test('a fable phase edited after grading still falls back to opus', () => {
  // The fail-safe sits BELOW the top tier on purpose: it fires on the common cases
  // (never profiled, hand-edited, --fast), and sending all of those to the most
  // expensive tier costs more than the risk it buys.
  const content = phaseFile({ complexity: 'high', model: 'fable' });
  const stale = { ...entryFor(content), bodyHash: 'deadbeefdeadbeef' };
  const r = resolveFromParts(content, stale);
  assert.equal(r.model, 'opus');
  assert.equal(r.stale, true);
});

test('a hand-edited model is honoured over the sidecar', () => {
  const content = phaseFile({ complexity: 'low', model: 'opus' });
  const r = resolveFromParts(content, entryFor(content));
  assert.equal(r.model, 'opus', 'frontmatter wins; the sidecar is provenance only');
});

// --- fail-safes -----------------------------------------------------------

test('missing model field falls back to opus', () => {
  const content = phaseFile({ complexity: 'low' });
  const r = resolveFromParts(content, entryFor(content));
  assert.equal(r.model, 'opus');
  assert.match(r.reason, /no-grade/);
});

test('no frontmatter at all falls back to opus', () => {
  const r = resolveFromParts('# Phase\n\nbody\n', null);
  assert.equal(r.model, 'opus');
  assert.match(r.reason, /no-grade/);
});

test('unrecognised model value falls back to opus', () => {
  const content = phaseFile({ complexity: 'low', model: 'gpt-4' });
  const r = resolveFromParts(content, entryFor(content));
  assert.equal(r.model, 'opus');
  assert.match(r.reason, /invalid-grade/);
});

test('opus-4.8 is no longer on the phase roster and falls back to opus', () => {
  // The Agent tool's `model` enum has no word for a pinned version, so a plan written before
  // the roster shrank must not spawn on something nobody can pass.
  const content = phaseFile({ complexity: 'medium', model: 'opus-4.8' });
  const r = resolveFromParts(content, entryFor(content));
  assert.equal(r.model, 'opus');
  assert.match(r.reason, /invalid-grade/);
});

test('missing sidecar entry falls back to opus', () => {
  const content = phaseFile({ complexity: 'low', model: 'sonnet' });
  const r = resolveFromParts(content, null);
  assert.equal(r.model, 'opus');
  assert.match(r.reason, /no-profile/);
});

test('body edited after profiling is stale and falls back to opus', () => {
  const content = phaseFile({ complexity: 'low', model: 'sonnet' });
  const stale = { ...entryFor(content), bodyHash: 'deadbeefdeadbeef' };
  const r = resolveFromParts(content, stale);
  assert.equal(r.model, 'opus');
  assert.equal(r.stale, true);
  assert.match(r.reason, /stale-profile/);
});

test('a sidecar entry with no bodyHash is treated as stale', () => {
  const content = phaseFile({ complexity: 'low', model: 'sonnet' });
  const r = resolveFromParts(content, { complexity: 'low', model: 'sonnet', reason: 'none' });
  assert.equal(r.model, 'opus', 'an older sidecar schema cannot prove freshness');
  assert.equal(r.stale, true);
});

// --- the property that makes overrides usable -----------------------------

test('editing only frontmatter does not make a phase stale', () => {
  const before = phaseFile({ complexity: 'low', model: 'sonnet' });
  const entry = entryFor(before);
  const after = phaseFile({ complexity: 'low', model: 'opus' });
  const r = resolveFromParts(after, entry);
  assert.equal(r.stale, false, 'an override is a metadata change, not a content change');
  assert.equal(r.model, 'opus');
});

// --- reason strings are for humans ---------------------------------------

test('reason carries the profiler explanation on the happy path', () => {
  const content = phaseFile({ complexity: 'high', model: 'opus', modelReason: '"risk-trigger:auth"' });
  const r = resolveFromParts(content, entryFor(content, { complexity: 'high', model: 'opus' }));
  assert.match(r.reason, /risk-trigger:auth/);
});

// --- the roster -------------------------------------------------------------

test('haiku is a first-class roster entry, not a typo the resolver rejects', () => {
  const content = phaseFile({ complexity: 'low', model: 'haiku' });
  const r = resolveFromParts(content, entryFor(content, { complexity: 'low', model: 'haiku' }));
  assert.equal(r.model, 'haiku');
  assert.equal(r.stale, false);
});

test('every roster entry spawns as its own alias', () => {
  assert.equal(spawnParam('haiku'), 'haiku');
  assert.equal(spawnParam('sonnet'), 'sonnet');
  assert.equal(spawnParam('opus'), 'opus');
  assert.equal(spawnParam('fable'), 'fable');
});

test('an unknown model spawns as the fail-safe rather than as no parameter at all', () => {
  assert.equal(spawnParam('opus-4.8'), 'opus');
  assert.equal(spawnParam(undefined), 'opus');
});

test('the roster is exactly the Agent tool model enum', () => {
  assert.deepEqual([...VALID_MODELS].sort(), ['fable', 'haiku', 'opus', 'sonnet']);
  assert.equal(VALID_MODELS.has('opus-4.8'), false, 'the enum cannot pass a pinned version');
});
