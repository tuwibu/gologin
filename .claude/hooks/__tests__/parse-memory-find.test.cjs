#!/usr/bin/env node
/**
 * Tests for parse-memory.cjs find (update-over-create similarity search).
 * Run: node --test .claude/hooks/__tests__/parse-memory-find.test.cjs
 */

const { describe, it, before, after } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const { cmdFind } = require('../../skills/memory-sync/scripts/parse-memory.cjs');

let dir;
before(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ck-find-'));
  fs.writeFileSync(path.join(dir, 'pricing-standard-plan.md'),
    '---\nmetadata:\n  type: project\n  id: pricing-standard-plan\n  tags: [pricing, plan]\n---\nStandard plan is $12/mo\n');
  fs.writeFileSync(path.join(dir, 'checkout-flow.md'),
    '---\nmetadata:\n  type: reference\n  id: checkout-flow\n  tags: [checkout]\n---\nCheckout uses VietQR\n');
});
after(() => { try { fs.rmSync(dir, { recursive: true, force: true }); } catch {} });

describe('parse-memory find', () => {
  it('ranks the matching fact above the gate threshold', () => {
    const r = cmdFind('pricing standard plan', { dir, top: 5 });
    assert.strictEqual(r.matches[0].id, 'pricing-standard-plan');
    assert.ok(r.matches[0].score >= 0.6, `expected score >= 0.6, got ${r.matches[0].score}`);
  });

  it('scores an unrelated keyword low', () => {
    const r = cmdFind('deployment pipeline yaml', { dir, top: 5 });
    assert.ok(r.matches.every((m) => m.score < 0.6), 'no unrelated fact should clear the gate');
  });

  it('returns empty matches for a missing dir without throwing', () => {
    const r = cmdFind('anything', { dir: path.join(dir, 'nope'), top: 5 });
    assert.deepStrictEqual(r.matches, []);
  });

  it('filters by --type', () => {
    const r = cmdFind('checkout', { dir, type: 'reference', top: 5 });
    assert.ok(r.matches.every((m) => m.type === 'reference'));
    assert.ok(r.matches.some((m) => m.id === 'checkout-flow'));
  });

  it('respects --top', () => {
    const r = cmdFind('plan', { dir, top: 1 });
    assert.strictEqual(r.matches.length, 1);
  });
});
