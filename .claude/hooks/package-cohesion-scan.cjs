#!/usr/bin/env node
/**
 * Package Cohesion Scan CLI - report whether one directory is overloaded
 *
 * Usage: node .claude/hooks/package-cohesion-scan.cjs scan <dir> [--json]
 *
 * Exit Codes:
 *   0 - Scan done (also when over threshold)
 *   2 - Missing argument or directory not found
 */

const fs = require('fs');
const path = require('path');
const { isHookEnabled } = require('./lib/ck-config-utils.cjs');
const { scanDirectory, loadCohesionConfig } = require('./lib/package-cohesion-detector.cjs');

function usage() {
  console.error('Usage: package-cohesion-scan.cjs scan <dir> [--json]');
  process.exit(2);
}

function main() {
  const args = process.argv.slice(2);
  const json = args.includes('--json');
  const positional = args.filter((a) => a !== '--json');
  if (positional[0] !== 'scan' || !positional[1]) usage();

  const dirAbs = path.resolve(positional[1]);
  let isDir = false;
  try { isDir = fs.statSync(dirAbs).isDirectory(); } catch { /* missing */ }
  if (!isDir) {
    console.error(`Directory not found: ${dirAbs}`);
    process.exit(2);
  }

  const cfg = loadCohesionConfig();
  let report;
  if (!isHookEnabled('package-cohesion-warning')) {
    report = {
      dir: dirAbs, disabled: true, excluded: false, sourceFileCount: 0,
      maxFiles: cfg.maxFiles, maxPrefixCluster: cfg.maxPrefixCluster,
      overFileLimit: false, clusters: [], overThreshold: false,
    };
  } else {
    const r = scanDirectory(dirAbs, cfg);
    report = {
      dir: r.dir, disabled: false, excluded: r.excluded, sourceFileCount: r.sourceFileCount,
      maxFiles: cfg.maxFiles, maxPrefixCluster: cfg.maxPrefixCluster,
      overFileLimit: r.overFileLimit, clusters: r.clusters, overThreshold: r.overThreshold,
    };
  }

  if (json) {
    console.log(JSON.stringify(report));
  } else {
    console.log(`${report.dir}: ${report.sourceFileCount} source files (max ${report.maxFiles})`);
    if (report.disabled) console.log('disabled');
    else if (report.excluded) console.log('excluded');
    for (const c of report.clusters) console.log(`  cluster '${c.prefix}': ${c.count} files`);
    console.log(report.overThreshold ? 'OVER THRESHOLD' : 'ok');
  }
  process.exit(0);
}

try {
  main();
} catch (e) {
  console.error('Scan failed:', e.message);
  process.exit(2);
}
