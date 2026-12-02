#!/usr/bin/env node
/**
 * Behavior tests for package-cohesion-warning.cjs (PreToolUse Write hook).
 * Business rule: creating a NEW source file in an overloaded directory (or an
 * overloaded name-prefix cluster) gets a non-blocking warning; nothing else does.
 * Run: node --test .claude/hooks/__tests__/package-cohesion-warning.test.cjs
 */

const { describe, it, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert');
const { spawnSync } = require('child_process');
const path = require('path');
const fs = require('fs');
const os = require('os');

const HOOK_PATH = path.join(__dirname, '..', 'package-cohesion-warning.cjs');

let tempDir;

function writeCkJson(config) {
  const claudeDir = path.join(tempDir, '.claude');
  fs.mkdirSync(claudeDir, { recursive: true });
  fs.writeFileSync(path.join(claudeDir, '.ck.json'), JSON.stringify(config));
}

function makeDir(rel, names) {
  const dir = path.join(tempDir, rel);
  fs.mkdirSync(dir, { recursive: true });
  for (const n of names) fs.writeFileSync(path.join(dir, n), '// x\n');
  return dir;
}

function numbered(count, nameFn, ext) {
  return Array.from({ length: count }, (_, i) => `${nameFn(i)}.${ext}`);
}

/** 40 source files with distinct prefixes (no cluster reaches 8). */
function fortyFileDir() {
  return makeDir('src/big', numbered(40, (i) => `widget${String.fromCharCode(97 + (i % 26))}${i}-part`, 'ts'));
}

function runHook(stdin) {
  const res = spawnSync('node', [HOOK_PATH], {
    cwd: tempDir,
    input: stdin,
    encoding: 'utf8',
    timeout: 10000,
    env: { ...process.env, HOME: tempDir, USERPROFILE: tempDir, CLAUDE_PROJECT_DIR: tempDir },
  });
  if (res.error) throw res.error;
  return { exitCode: res.status, stdout: res.stdout || '', stderr: res.stderr || '' };
}

function writePayload(filePath) {
  return JSON.stringify({ tool_name: 'Write', tool_input: { file_path: filePath, content: 'x' }, cwd: tempDir });
}

function parseOutput(stdout) {
  assert.ok(stdout.trim(), 'expected JSON on stdout');
  return JSON.parse(stdout.trim());
}

describe('package-cohesion-warning.cjs', () => {
  beforeEach(() => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pkg-cohesion-hook-'));
    writeCkJson({});
  });

  afterEach(() => {
    try { fs.rmSync(tempDir, { recursive: true, force: true }); } catch { /* Windows file locks */ }
  });

  it('warns without deciding permission when a new source file lands in a 40-file directory', () => {
    const dir = fortyFileDir();
    const { exitCode, stdout } = runHook(writePayload(path.join(dir, 'brand-new-thing.ts')));

    assert.strictEqual(exitCode, 0);
    const out = parseOutput(stdout).hookSpecificOutput;
    assert.ok(out, 'hookSpecificOutput present');
    assert.strictEqual(out.hookEventName, 'PreToolUse');
    assert.match(out.additionalContext, /40/, 'mentions the file count');
    assert.match(out.additionalContext, /\.claude\/rules\/package-cohesion\.md/, 'points to the rule');
    assert.ok(!('permissionDecision' in out), 'must not auto-approve or block the Write');
  });

  it('suggests a sub-package when the name-prefix cluster reaches 8 files', () => {
    const dir = makeDir('src/sync', [
      ...numbered(8, (i) => `merge_step${i}`, 'go'),
      'reader.go',
      'writer.go',
    ]);
    const { exitCode, stdout } = runHook(writePayload(path.join(dir, 'merge_conflict.go')));

    assert.strictEqual(exitCode, 0);
    const out = parseOutput(stdout).hookSpecificOutput;
    assert.match(out.additionalContext, /merge\//, 'suggests merge/ sub-package');
    assert.ok(!('permissionDecision' in out));
  });

  it('stays silent when overwriting a file that already exists', () => {
    const dir = fortyFileDir();
    const existing = fs.readdirSync(dir)[0];
    const { exitCode, stdout } = runHook(writePayload(path.join(dir, existing)));

    assert.strictEqual(exitCode, 0);
    assert.strictEqual(stdout.trim(), '');
  });

  it('stays silent for non-source files such as markdown', () => {
    const dir = fortyFileDir();
    const { exitCode, stdout } = runHook(writePayload(path.join(dir, 'NOTES.md')));

    assert.strictEqual(exitCode, 0);
    assert.strictEqual(stdout.trim(), '');
  });

  it('stays silent when the hook is disabled in .ck.json', () => {
    writeCkJson({ hooks: { 'package-cohesion-warning': false } });
    const dir = fortyFileDir();
    const { exitCode, stdout } = runHook(writePayload(path.join(dir, 'brand-new-thing.ts')));

    assert.strictEqual(exitCode, 0);
    assert.strictEqual(stdout.trim(), '');
  });

  it('honours a configured maxFiles threshold', () => {
    writeCkJson({ hooks: { 'package-cohesion-warning': { maxFiles: 5 } } });
    const dir = makeDir('src/small', ['alpha.ts', 'bravo.ts', 'charlie.ts', 'delta.ts', 'echo.ts']);
    const { exitCode, stdout } = runHook(writePayload(path.join(dir, 'foxtrot.ts')));

    assert.strictEqual(exitCode, 0);
    const out = parseOutput(stdout).hookSpecificOutput;
    assert.ok(out.additionalContext, 'warning emitted under configured threshold');
    assert.ok(!('permissionDecision' in out));
  });

  it('fails open on malformed stdin JSON', () => {
    const { exitCode, stdout } = runHook('{not json');

    assert.strictEqual(exitCode, 0);
    assert.strictEqual(stdout.trim(), '');
  });
});
