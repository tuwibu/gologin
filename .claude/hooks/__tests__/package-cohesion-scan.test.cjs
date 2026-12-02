#!/usr/bin/env node
/**
 * Behavior tests for package-cohesion-scan.cjs: the JSON contract /plan and
 * /restructure consume to decide whether a directory needs splitting.
 * Run: node --test .claude/hooks/__tests__/package-cohesion-scan.test.cjs
 */

const { describe, it, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert');
const { spawnSync } = require('child_process');
const path = require('path');
const fs = require('fs');
const os = require('os');

const CLI_PATH = path.join(__dirname, '..', 'package-cohesion-scan.cjs');

let tempDir;

function writeCkJson(config) {
  const claudeDir = path.join(tempDir, '.claude');
  fs.mkdirSync(claudeDir, { recursive: true });
  fs.writeFileSync(path.join(claudeDir, '.ck.json'), JSON.stringify(config));
}

/** 40 source files: 8 share the `merge` prefix, 32 have distinct prefixes. */
function fortyFileDir() {
  const dir = path.join(tempDir, 'src', 'big');
  fs.mkdirSync(dir, { recursive: true });
  const names = [
    ...Array.from({ length: 8 }, (_, i) => `merge_step${i}.go`),
    ...Array.from({ length: 32 }, (_, i) => `part${String.fromCharCode(97 + (i % 26))}${i}-unit.go`),
  ];
  for (const n of names) fs.writeFileSync(path.join(dir, n), 'package big\n');
  return dir;
}

function runCli(args) {
  const res = spawnSync('node', [CLI_PATH, ...args], {
    cwd: tempDir,
    encoding: 'utf8',
    timeout: 10000,
    env: { ...process.env, HOME: tempDir, USERPROFILE: tempDir, CLAUDE_PROJECT_DIR: tempDir },
  });
  if (res.error) throw res.error;
  return { exitCode: res.status, stdout: res.stdout || '', stderr: res.stderr || '' };
}

describe('package-cohesion-scan.cjs', () => {
  beforeEach(() => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pkg-cohesion-scan-'));
    writeCkJson({});
  });

  afterEach(() => {
    try { fs.rmSync(tempDir, { recursive: true, force: true }); } catch { /* Windows file locks */ }
  });

  it('reports an overloaded 40-file directory as overThreshold with cluster details', () => {
    const dir = fortyFileDir();
    const { exitCode, stdout } = runCli(['scan', dir, '--json']);

    assert.strictEqual(exitCode, 0);
    const out = JSON.parse(stdout.trim());
    assert.strictEqual(out.overThreshold, true);
    assert.strictEqual(out.sourceFileCount, 40);
    assert.strictEqual(out.disabled, false);
    assert.ok(Array.isArray(out.clusters), 'clusters is an array');
    const merge = out.clusters.find((c) => c.prefix === 'merge');
    assert.ok(merge, 'merge cluster reported');
    assert.strictEqual(merge.count, 8);
    assert.ok(Array.isArray(merge.files) && merge.files.length === 8);
    for (const c of out.clusters) {
      assert.strictEqual(typeof c.prefix, 'string');
      assert.strictEqual(typeof c.count, 'number');
      assert.ok(Array.isArray(c.files));
    }
  });

  it('exits 2 when the directory does not exist', () => {
    const { exitCode } = runCli(['scan', path.join(tempDir, 'does-not-exist'), '--json']);
    assert.strictEqual(exitCode, 2);
  });

  it('reports disabled and not over threshold when the feature is switched off', () => {
    writeCkJson({ hooks: { 'package-cohesion-warning': false } });
    const dir = fortyFileDir();
    const { exitCode, stdout } = runCli(['scan', dir, '--json']);

    assert.strictEqual(exitCode, 0);
    const out = JSON.parse(stdout.trim());
    assert.strictEqual(out.disabled, true);
    assert.strictEqual(out.overThreshold, false);
  });
});
