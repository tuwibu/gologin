#!/usr/bin/env node
/**
 * Package Cohesion Warning Hook - warn when a NEW source file lands in an overloaded package
 *
 * Fires on: PreToolUse (Write)
 * Purpose: Nudge toward a sub-package when the target directory (or a name-prefix cluster
 *          inside it) is already large. Warn-only: never emits permissionDecision.
 *
 * Exit Codes:
 *   0 - Always (fail-open, non-blocking)
 */

// Crash wrapper
try {
  const fs = require('fs');
  const path = require('path');
  const { isHookEnabled } = require('./lib/ck-config-utils.cjs');
  const { createHookTimer, logHookCrash } = require('./lib/hook-logger.cjs');
  const {
    evaluateNewFile,
    isCohesionSourceFile,
    loadCohesionConfig,
  } = require('./lib/package-cohesion-detector.cjs');

  if (!isHookEnabled('package-cohesion-warning')) {
    process.exit(0);
  }

  try {
    const timer = createHookTimer('package-cohesion-warning', { event: 'PreToolUse', tool: 'Write' });
    const payload = JSON.parse(fs.readFileSync(0, 'utf8'));
    const filePath = payload && payload.tool_input && payload.tool_input.file_path;

    if (!payload || payload.tool_name !== 'Write' || typeof filePath !== 'string' || !filePath) {
      timer.end({ status: 'skip', exit: 0 });
      process.exit(0);
    }

    const root = payload.cwd || process.cwd();
    const fileAbs = path.resolve(root, filePath);

    if (!isCohesionSourceFile(path.basename(fileAbs)) || fs.existsSync(fileAbs)) {
      timer.end({ status: 'skip', exit: 0 });
      process.exit(0);
    }

    const result = evaluateNewFile(fileAbs, loadCohesionConfig(), { projectRoot: root });
    if (result.warn) {
      const context = `## Package cohesion warning:
${result.suggestion}
- Prefer a focused sub-package over adding another file here; see .claude/rules/package-cohesion.md`;
      console.log(JSON.stringify({
        "hookSpecificOutput": {
          "hookEventName": "PreToolUse",
          "additionalContext": context
        }
      }));
    }

    timer.end({ status: result.warn ? 'warn' : 'ok', exit: 0 });
    process.exit(0);

  } catch (error) {
    console.error('WARN: Hook error, allowing operation -', error.message);
    logHookCrash('package-cohesion-warning', error, { event: 'PreToolUse', tool: 'Write' });
    process.exit(0);
  }
} catch (e) {
  try {
    const { logHookCrash } = require('./lib/hook-logger.cjs');
    logHookCrash('package-cohesion-warning', e, { event: 'PreToolUse', tool: 'Write' });
  } catch (_) {}
  process.exit(0); // fail-open
}
