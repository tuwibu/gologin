'use strict';

/**
 * Tests for frontmatter-utils.cjs
 * Run: node --test .claude/hooks/lib/__tests__/frontmatter-utils.test.cjs
 *
 * parseFrontmatter must stay behaviour-identical to the two copies it replaces
 * (epic-state.cjs and validate-kit.cjs, which were byte-identical).
 * updateFrontmatter is new: it must preserve key order, untouched keys, the body,
 * and the file's line-ending style.
 */

const { test } = require('node:test');
const assert = require('node:assert');
const {
  parseFrontmatter,
  updateFrontmatter,
  stripFrontmatter,
} = require('../frontmatter-utils.cjs');

const LF = '---\nphase: 1\ntitle: "A title"\nstatus: pending\n---\n\n# Body\n\ntext\n';
const CRLF = LF.replace(/\n/g, '\r\n');

// --- parseFrontmatter: parity with the replaced copies ---------------------

test('parse: returns null when there is no frontmatter', () => {
  assert.equal(parseFrontmatter('# Just a heading\n'), null);
});

test('parse: reads flat key/value pairs', () => {
  const fm = parseFrontmatter(LF);
  assert.equal(fm.phase, '1');
  assert.equal(fm.status, 'pending');
});

test('parse: keeps quotes and does not coerce types', () => {
  const fm = parseFrontmatter(LF);
  assert.equal(fm.title, '"A title"', 'value is the raw trimmed string');
  assert.equal(typeof fm.phase, 'string', 'numbers stay strings');
});

test('parse: splits on the first colon so values may contain colons', () => {
  const fm = parseFrontmatter('---\nreason: "risk-trigger:payments"\n---\n');
  assert.equal(fm.reason, '"risk-trigger:payments"');
});

test('parse: array values are returned verbatim, not parsed', () => {
  const fm = parseFrontmatter('---\ndependencies: [2, 3]\n---\n');
  assert.equal(fm.dependencies, '[2, 3]');
});

test('parse: skips lines without a colon', () => {
  const fm = parseFrontmatter('---\nphase: 1\nnot a pair\nstatus: done\n---\n');
  assert.deepEqual(Object.keys(fm), ['phase', 'status']);
});

test('parse: handles CRLF', () => {
  const fm = parseFrontmatter(CRLF);
  assert.equal(fm.phase, '1');
  assert.equal(fm.status, 'pending');
});

test('parse: empty frontmatter block yields an empty object', () => {
  assert.deepEqual(parseFrontmatter('---\n\n---\n'), {});
});

// --- updateFrontmatter: round-trip safety ---------------------------------

test('update: empty patch returns the input unchanged', () => {
  assert.equal(updateFrontmatter(LF, {}), LF);
  assert.equal(updateFrontmatter(CRLF, {}), CRLF);
});

test('update: replaces an existing key in place, keeping order', () => {
  const out = updateFrontmatter(LF, { status: 'done' });
  assert.match(out, /---\nphase: 1\ntitle: "A title"\nstatus: done\n---/);
});

test('update: appends a new key at the end of the block', () => {
  const out = updateFrontmatter(LF, { complexity: 'high' });
  assert.match(out, /status: pending\ncomplexity: high\n---/);
});

test('update: leaves the body byte-identical', () => {
  const out = updateFrontmatter(LF, { status: 'done' });
  assert.equal(out.slice(out.indexOf('---', 3) + 4), LF.slice(LF.indexOf('---', 3) + 4));
});

test('update: preserves CRLF line endings', () => {
  const out = updateFrontmatter(CRLF, { status: 'done' });
  assert.ok(out.includes('status: done\r\n'), 'rewritten line keeps CRLF');
  assert.ok(!/[^\r]\n/.test(out), 'no bare LF introduced');
});

test('update: writes values verbatim so callers control quoting', () => {
  const out = updateFrontmatter(LF, { reason: '"risk-trigger:payments"' });
  assert.ok(out.includes('reason: "risk-trigger:payments"'));
  assert.equal(parseFrontmatter(out).reason, '"risk-trigger:payments"', 'survives a round trip');
});

test('update: several keys at once, mixing replace and append', () => {
  const fm = parseFrontmatter(updateFrontmatter(LF, { status: 'done', model: 'opus' }));
  assert.equal(fm.status, 'done');
  assert.equal(fm.model, 'opus');
  assert.equal(fm.phase, '1', 'untouched keys survive');
});

test('update: creates a block when the file has none', () => {
  const out = updateFrontmatter('# Body only\n', { model: 'sonnet' });
  assert.equal(parseFrontmatter(out).model, 'sonnet');
  assert.ok(out.endsWith('# Body only\n'), 'original content is kept below the block');
});

test('update: no frontmatter and no patch is a no-op', () => {
  assert.equal(updateFrontmatter('# Body only\n', {}), '# Body only\n');
});

// --- stripFrontmatter: content identity independent of metadata -----------

test('strip: returns the body without the frontmatter block', () => {
  assert.equal(stripFrontmatter(LF), '# Body\n\ntext\n');
});

test('strip: returns the whole text when there is no frontmatter', () => {
  assert.equal(stripFrontmatter('# Body only\n'), '# Body only\n');
});

test('strip: a frontmatter-only edit leaves the body identical', () => {
  const edited = updateFrontmatter(LF, { model: 'opus', status: 'done' });
  assert.equal(
    stripFrontmatter(edited),
    stripFrontmatter(LF),
    'overriding a generated field must not read as a content change'
  );
});

test('strip: works on CRLF input', () => {
  assert.equal(stripFrontmatter(CRLF), '# Body\r\n\r\ntext\r\n');
});
