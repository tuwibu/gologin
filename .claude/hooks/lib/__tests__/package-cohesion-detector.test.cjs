'use strict';

/**
 * Tests for package-cohesion-detector.cjs
 * Run: node --test .claude/hooks/lib/__tests__/package-cohesion-detector.test.cjs
 *
 * Business rule: a new file landing in an overloaded directory (too many source
 * files, or too many files sharing its name prefix) gets a warning; otherwise silence.
 * Only files that already exist are counted, and tests / generated / non-source
 * files never count toward the load.
 */

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const {
  evaluateNewFile,
  scanDirectory,
  DEFAULTS,
} = require('../package-cohesion-detector.cjs');

/** Fresh temp project root; caller removes it. */
function makeRoot() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'ck-cohesion-'));
}

/** Create empty files `names` inside `dir` (created if missing). */
function touch(dir, names) {
  fs.mkdirSync(dir, { recursive: true });
  for (const n of names) fs.writeFileSync(path.join(dir, n), '');
}

/** N distinct all-letter base names (aa, ab, ...) so no prefix clusters form. */
function distinctNames(n, ext) {
  const out = [];
  for (let i = 0; i < n; i++) {
    const a = String.fromCharCode(97 + Math.floor(i / 26));
    const b = String.fromCharCode(97 + (i % 26));
    out.push(`q${a}${b}.${ext}`);
  }
  return out;
}

function cfg(overrides = {}) {
  return { ...DEFAULTS, ...overrides };
}

function withRoot(fn) {
  const root = makeRoot();
  try {
    fn(root);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
}

// --- total file-count threshold -------------------------------------------

test('file-count: 40 existing source files -> new file warns with file-count', () => {
  withRoot((root) => {
    const pkg = path.join(root, 'pkg');
    touch(pkg, distinctNames(40, 'go'));
    const r = evaluateNewFile(path.join(pkg, 'zzznew.go'), cfg(), { projectRoot: root });
    assert.equal(r.warn, true);
    assert.ok(r.reasons.includes('file-count'));
    assert.equal(r.existingCount, 40);
  });
});

test('file-count: 39 existing source files -> no warning', () => {
  withRoot((root) => {
    const pkg = path.join(root, 'pkg');
    touch(pkg, distinctNames(39, 'go'));
    const r = evaluateNewFile(path.join(pkg, 'zzznew.go'), cfg(), { projectRoot: root });
    assert.equal(r.warn, false);
    assert.equal(r.existingCount, 39);
  });
});

// --- prefix-cluster threshold ---------------------------------------------

test('prefix-cluster: 8 merge_*.go -> new merge_x.go warns and suggests merge/', () => {
  withRoot((root) => {
    const pkg = path.join(root, 'pkg');
    touch(pkg, ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'].map((s) => `merge_${s}.go`));
    const r = evaluateNewFile(path.join(pkg, 'merge_x.go'), cfg(), { projectRoot: root });
    assert.equal(r.warn, true);
    assert.ok(r.reasons.includes('prefix-cluster'));
    assert.equal(r.prefix, 'merge');
    assert.equal(r.clusterCount, 8);
    assert.ok(JSON.stringify(r.suggestion).includes('merge/'));
  });
});

test('prefix-cluster: 7 merge_*.go -> no warning', () => {
  withRoot((root) => {
    const pkg = path.join(root, 'pkg');
    touch(pkg, ['a', 'b', 'c', 'd', 'e', 'f', 'g'].map((s) => `merge_${s}.go`));
    const r = evaluateNewFile(path.join(pkg, 'merge_x.go'), cfg(), { projectRoot: root });
    assert.equal(r.warn, false);
  });
});

// --- files that never count -----------------------------------------------

test('test files are not counted toward the load', () => {
  withRoot((root) => {
    const pkg = path.join(root, 'pkg');
    touch(pkg, distinctNames(39, 'go'));
    touch(pkg, ['ta_test.go', 'tb_test.go', 'tc_test.go', 'td_test.go', 'te_test.go']);
    touch(pkg, ['ua.test.ts', 'ub.test.ts', 'uc.test.ts', 'ud.test.ts', 'ue.test.ts']);
    const r = evaluateNewFile(path.join(pkg, 'zzznew.go'), cfg(), { projectRoot: root });
    assert.equal(r.warn, false);
    assert.equal(r.existingCount, 39);
  });
});

test('generated files are not counted toward the load', () => {
  withRoot((root) => {
    const pkg = path.join(root, 'pkg');
    touch(pkg, distinctNames(39, 'go'));
    touch(pkg, ['api.pb.go', 'model.pb.go']);
    const r = evaluateNewFile(path.join(pkg, 'zzznew.go'), cfg(), { projectRoot: root });
    assert.equal(r.warn, false);
    assert.equal(r.existingCount, 39);
  });
});

test('non-source files (md/json/png) are not counted toward the load', () => {
  withRoot((root) => {
    const pkg = path.join(root, 'pkg');
    touch(pkg, distinctNames(39, 'go'));
    touch(pkg, ['README.md', 'notes.md', 'config.json', 'data.json', 'logo.png']);
    const r = evaluateNewFile(path.join(pkg, 'zzznew.go'), cfg(), { projectRoot: root });
    assert.equal(r.warn, false);
    assert.equal(r.existingCount, 39);
  });
});

// --- naming conventions ---------------------------------------------------

test('camelCase and kebab-case names with the same prefix form one cluster', () => {
  withRoot((root) => {
    const pkg = path.join(root, 'pkg');
    touch(pkg, [
      'mergeAlpha.ts', 'mergeBeta.ts', 'mergeGamma.ts', 'mergeDelta.ts',
      'merge-epsilon.ts', 'merge-zeta.ts', 'merge-eta.ts', 'merge-theta.ts',
    ]);
    const r = evaluateNewFile(path.join(pkg, 'mergeY.ts'), cfg(), { projectRoot: root });
    assert.equal(r.warn, true);
    assert.ok(r.reasons.includes('prefix-cluster'));
    assert.equal(r.clusterCount, 8);
  });
});

test('ignorePrefixes: 8 useFoo.ts files do not trigger a cluster warning', () => {
  withRoot((root) => {
    const pkg = path.join(root, 'pkg');
    touch(pkg, ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'].map((s) => `use${s}oo.ts`));
    const r = evaluateNewFile(path.join(pkg, 'useBar.ts'), cfg(), { projectRoot: root });
    assert.ok(!r.reasons.includes('prefix-cluster'));
    assert.equal(r.warn, false);
  });
});

// --- configuration --------------------------------------------------------

test('exclude: a directory matching **/migrations/ is excluded and never warns', () => {
  withRoot((root) => {
    const mig = path.join(root, 'db', 'migrations');
    touch(mig, distinctNames(50, 'go'));
    const c = cfg({ exclude: ['**/migrations/'] });
    assert.equal(scanDirectory(mig, c, { projectRoot: root }).excluded, true);
    const r = evaluateNewFile(path.join(mig, 'zzznew.go'), c, { projectRoot: root });
    assert.equal(r.warn, false);
  });
});

test('custom maxFiles threshold is honoured', () => {
  withRoot((root) => {
    const pkg = path.join(root, 'pkg');
    touch(pkg, distinctNames(10, 'go'));
    const r = evaluateNewFile(path.join(pkg, 'zzznew.go'), cfg({ maxFiles: 10 }), { projectRoot: root });
    assert.equal(r.warn, true);
    assert.ok(r.reasons.includes('file-count'));
  });
});

// --- robustness -----------------------------------------------------------

test('non-existent directory -> no warning, no throw', () => {
  withRoot((root) => {
    const missing = path.join(root, 'does', 'not', 'exist');
    let r;
    assert.doesNotThrow(() => {
      r = evaluateNewFile(path.join(missing, 'x.go'), cfg(), { projectRoot: root });
    });
    assert.equal(r.warn, false);
  });
});

test('directory outside project root ignores exclude but still warns, never throws', () => {
  const rootA = makeRoot();
  const rootB = makeRoot();
  try {
    touch(rootB, distinctNames(40, 'go'));
    let r;
    assert.doesNotThrow(() => {
      r = evaluateNewFile(path.join(rootB, 'zzznew.go'), cfg({ exclude: ['**'] }), { projectRoot: rootA });
    });
    assert.equal(r.warn, true);
    assert.ok(r.reasons.includes('file-count'));
  } finally {
    fs.rmSync(rootA, { recursive: true, force: true });
    fs.rmSync(rootB, { recursive: true, force: true });
  }
});
