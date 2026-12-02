#!/usr/bin/env node
/**
 * Tests for parse-memory.cjs supersede + widened-heuristic logic.
 * Run: node --test .claude/hooks/__tests__/parse-memory-supersede.test.cjs
 *
 * Covers:
 * - supersedes retires the referenced fact (removed from output)
 * - dangling supersedes ref is surfaced, never drops a fact
 * - widened heuristic flags shared-tags / id-root pairs without removing them
 * - regression: exact-dedup still keeps the most-recently-updated copy
 */

const { describe, it } = require('node:test');
const assert = require('node:assert');

const { cmdDedup } = require('../../skills/memory-sync/scripts/parse-memory.cjs');

describe('parse-memory supersede', () => {
  it('retires a fact that is superseded by a present fact', () => {
    const r = cmdDedup(JSON.stringify([
      { id: 'pricing-v1', type: 'project', updated: '2026-01-01', tags: ['pricing'], content: 'Standard plan is $10/mo' },
      { id: 'pricing-v2', type: 'project', updated: '2026-07-01', tags: ['pricing'], supersedes: 'pricing-v1', content: 'Standard plan is $12/mo' },
    ]));
    const ids = r.facts.map((f) => f.id);
    assert.ok(!ids.includes('pricing-v1'), 'superseded fact must be dropped');
    assert.ok(ids.includes('pricing-v2'), 'superseding fact must remain');
    assert.strictEqual(r.supersededRemoved, 1);
    assert.ok(r.removedIds.includes('pricing-v1'), 'removedIds must include the superseded id');
  });

  it('accepts an array of supersedes ids', () => {
    const r = cmdDedup(JSON.stringify([
      { id: 'a', type: 'project', updated: '2026-01-01', content: 'old A' },
      { id: 'b', type: 'project', updated: '2026-01-01', content: 'old B' },
      { id: 'c', type: 'project', updated: '2026-07-01', supersedes: ['a', 'b'], content: 'new merged C' },
    ]));
    const ids = r.facts.map((f) => f.id);
    assert.deepStrictEqual(ids, ['c']);
    assert.strictEqual(r.supersededRemoved, 2);
  });

  it('surfaces a dangling supersedes ref without dropping any fact', () => {
    const r = cmdDedup(JSON.stringify([
      { id: 'ghost', type: 'project', updated: '2026-07-02', supersedes: 'does-not-exist', content: 'still here' },
    ]));
    assert.strictEqual(r.facts.length, 1, 'no fact dropped on dangling ref');
    assert.strictEqual(r.danglingSupersedes.length, 1);
    assert.strictEqual(r.danglingSupersedes[0].missingRef, 'does-not-exist');
  });
});

describe('parse-memory widened heuristic', () => {
  it('flags a shared-tags pair (different first lines) without removing it', () => {
    const r = cmdDedup(JSON.stringify([
      { id: 'x', type: 'project', updated: '2026-07-01', tags: ['pricing', 'plan'], content: 'Standard plan is $12/mo' },
      { id: 'y', type: 'project', updated: '2026-07-03', tags: ['pricing', 'plan'], content: 'VAT applies on top' },
    ]));
    assert.strictEqual(r.facts.length, 2, 'shared-tags pairs are flagged, not removed');
    const dupe = r.possibleDupes.find((d) => d.reason === 'shared-tags');
    assert.ok(dupe, 'expected a shared-tags possibleDupe');
  });

  it('flags an id-root pair (version-suffix stripped)', () => {
    const r = cmdDedup(JSON.stringify([
      { id: 'flow-checkout-2', type: 'project', updated: '2026-07-01', content: 'checkout flow rev 2' },
      { id: 'flow-checkout-3', type: 'project', updated: '2026-07-02', content: 'checkout flow rev 3' },
    ]));
    assert.strictEqual(r.facts.length, 2);
    const dupe = r.possibleDupes.find((d) => d.reason === 'id-root');
    assert.ok(dupe, 'expected an id-root possibleDupe');
  });
});

describe('parse-memory exact-dedup regression', () => {
  it('keeps the most-recently-updated copy of identical content', () => {
    const r = cmdDedup(JSON.stringify([
      { id: 'old', type: 'project', updated: '2026-01-01', content: 'same content here' },
      { id: 'new', type: 'project', updated: '2026-07-01', content: 'same content here' },
    ]));
    const ids = r.facts.map((f) => f.id);
    assert.deepStrictEqual(ids, ['new']);
    assert.strictEqual(r.exactRemoved, 1);
    assert.ok(r.removedIds.includes('old'));
  });
});
