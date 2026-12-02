'use strict';

/**
 * Package cohesion detector. Counts source files in one directory (non-recursive)
 * and decides whether a new file landing there should be warned about, because the
 * directory is overloaded or its name-prefix cluster is. Reads directory entry names
 * only; never reads file contents, never throws (fail-open).
 */

const fs = require('fs');
const path = require('path');
const Ignore = require('../scout-block/vendor/ignore.cjs');
const { getHookOption } = require('./ck-config-utils.cjs');

const HOOK_NAME = 'package-cohesion-warning';

const DEFAULTS = {
  maxFiles: 40,
  maxPrefixCluster: 8,
  exclude: [],
  ignorePrefixes: ['index', 'main', 'types', 'utils', 'use', 'get', 'set', 'is', 'has', 'new', 'mock'],
};

const SOURCE_EXTENSIONS = new Set([
  'go', 'ts', 'tsx', 'js', 'jsx', 'mjs', 'cjs', 'py', 'rs', 'java', 'kt', 'swift', 'cs',
  'rb', 'php', 'dart', 'vue', 'svelte', 'c', 'cc', 'cpp', 'h', 'hpp', 'scala',
]);

const TEST_FILE_RE = /_test\.go$|\.(test|spec)\.|^test_.*\.py$|_test\.py$/;
const GENERATED_FILE_RE = /\.pb\.go$|_gen\.go$|^zz_generated|\.generated\.|\.g\.dart$|\.d\.ts$/;

/**
 * Name prefix used for clustering: first token of the basename, split on `_`, `-`, `.`
 * and on lower-to-upper camelCase boundaries, lowercased.
 * @param {string} basename
 * @returns {string} prefix, or '' when no token exists
 */
function filePrefix(basename) {
  const head = String(basename).split(/[_\-.]/)[0];
  return (head.split(/(?<=[a-z0-9])(?=[A-Z])/)[0] || '').toLowerCase();
}

/**
 * True when the file name has a source extension and is neither a test nor generated file.
 * @param {string} name
 * @returns {boolean}
 */
function isCohesionSourceFile(name) {
  const base = String(name);
  const dot = base.lastIndexOf('.');
  if (dot <= 0) return false;
  if (!SOURCE_EXTENSIONS.has(base.slice(dot + 1).toLowerCase())) return false;
  return !TEST_FILE_RE.test(base) && !GENERATED_FILE_RE.test(base);
}

function mergeConfig(cfg) {
  return { ...DEFAULTS, ...(cfg && typeof cfg === 'object' ? cfg : {}) };
}

function isIgnoredPrefix(prefix, cfg) {
  const list = Array.isArray(cfg.ignorePrefixes) ? cfg.ignorePrefixes : [];
  return list.some((p) => String(p).toLowerCase() === prefix);
}

/**
 * Whether an absolute path matches the exclude patterns, matched against its path
 * relative to the project root. Paths outside the root are never excluded.
 */
function isExcluded(absPath, exclude, projectRoot) {
  if (!Array.isArray(exclude) || exclude.length === 0) return false;
  const rel = path.relative(projectRoot, absPath);
  if (!rel || rel === '..' || rel.startsWith('..' + path.sep) || path.isAbsolute(rel)) return false;
  const posix = rel.split(path.sep).join('/');
  try {
    const ig = Ignore().add(exclude);
    return ig.ignores(posix) || ig.ignores(posix + '/');
  } catch {
    return false;
  }
}

/** Source file names directly inside dirAbs. Missing or unreadable directory -> []. */
function listSourceFiles(dirAbs) {
  let entries;
  try {
    entries = fs.readdirSync(dirAbs, { withFileTypes: true });
  } catch {
    return [];
  }
  return entries
    .filter((e) => e.isFile() && isCohesionSourceFile(e.name))
    .map((e) => e.name);
}

function clusterFiles(names, cfg) {
  const groups = new Map();
  for (const name of names) {
    const prefix = filePrefix(name);
    if (!prefix || isIgnoredPrefix(prefix, cfg)) continue;
    if (!groups.has(prefix)) groups.set(prefix, []);
    groups.get(prefix).push(name);
  }
  return [...groups]
    .filter(([, files]) => files.length >= cfg.maxPrefixCluster)
    .map(([prefix, files]) => ({ prefix, count: files.length, files }))
    .sort((a, b) => b.count - a.count);
}

/**
 * Load load-bearing counts for one directory (non-recursive).
 * @param {string} dirAbs - absolute directory path
 * @param {object} cfg - maxFiles, maxPrefixCluster, exclude, ignorePrefixes
 * @param {{projectRoot?: string}} [opts]
 */
function scanDirectory(dirAbs, cfg, opts = {}) {
  const c = mergeConfig(cfg);
  const projectRoot = opts.projectRoot || process.cwd();
  try {
    const excluded = isExcluded(dirAbs, c.exclude, projectRoot);
    const names = listSourceFiles(dirAbs);
    const overFileLimit = !excluded && names.length >= c.maxFiles;
    const clusters = excluded ? [] : clusterFiles(names, c);
    return {
      dir: dirAbs,
      excluded,
      sourceFileCount: names.length,
      clusters,
      overFileLimit,
      overThreshold: overFileLimit || clusters.length > 0,
    };
  } catch {
    return { dir: dirAbs, excluded: false, sourceFileCount: 0, clusters: [], overFileLimit: false, overThreshold: false };
  }
}

/**
 * Decide whether a new file added to its directory should be warned about. Only files
 * already on disk are counted; the new file itself is not.
 * @param {string} fileAbs - absolute path of the new file
 * @param {object} cfg - maxFiles, maxPrefixCluster, exclude, ignorePrefixes
 * @param {{projectRoot?: string}} [opts]
 * @returns {{warn: boolean, reasons: string[], dir: string, prefix: string,
 *   existingCount: number, clusterCount: number, suggestion: string|null}}
 */
function evaluateNewFile(fileAbs, cfg, opts = {}) {
  const c = mergeConfig(cfg);
  const projectRoot = opts.projectRoot || process.cwd();
  try {
    const dirAbs = path.dirname(fileAbs);
    const base = path.basename(fileAbs);
    const prefix = filePrefix(base);
    const excluded = isExcluded(dirAbs, c.exclude, projectRoot) || isExcluded(fileAbs, c.exclude, projectRoot);
    const existing = listSourceFiles(dirAbs).filter((n) => n !== base);
    const existingCount = existing.length;
    const clusterCount = prefix && !isIgnoredPrefix(prefix, c)
      ? existing.filter((n) => filePrefix(n) === prefix).length
      : 0;

    const reasons = [];
    if (isCohesionSourceFile(base) && !excluded) {
      if (existingCount >= c.maxFiles) reasons.push('file-count');
      if (clusterCount >= c.maxPrefixCluster) reasons.push('prefix-cluster');
    }

    const lines = [];
    if (reasons.includes('file-count')) {
      lines.push(`${dirAbs} có ${existingCount} file nguồn (ngưỡng ${c.maxFiles})`);
    }
    if (reasons.includes('prefix-cluster')) {
      lines.push(`${clusterCount} file cùng prefix '${prefix}' → đặt file mới vào sub-package '${prefix}/'`);
      if (path.extname(base).toLowerCase() === '.go') {
        lines.push('package con không import package cha');
      }
    }

    return {
      warn: reasons.length > 0,
      reasons,
      dir: dirAbs,
      prefix,
      existingCount,
      clusterCount,
      suggestion: lines.length > 0 ? lines.join('\n') : null,
    };
  } catch {
    return {
      warn: false,
      reasons: [],
      dir: String(fileAbs),
      prefix: '',
      existingCount: 0,
      clusterCount: 0,
      suggestion: null,
    };
  }
}

/**
 * Read cohesion options from the hook config. Wrong-typed values fall back to DEFAULTS.
 * @returns {{maxFiles: number, maxPrefixCluster: number, exclude: string[], ignorePrefixes: string[]}}
 */
function loadCohesionConfig() {
  const read = (key) => {
    try {
      return getHookOption(HOOK_NAME, key, DEFAULTS[key]);
    } catch {
      return DEFAULTS[key];
    }
  };
  const positiveInt = (key) => {
    const v = read(key);
    return Number.isInteger(v) && v > 0 ? v : DEFAULTS[key];
  };
  const stringList = (key) => {
    const v = read(key);
    return Array.isArray(v) && v.every((x) => typeof x === 'string') ? v : DEFAULTS[key];
  };
  return {
    maxFiles: positiveInt('maxFiles'),
    maxPrefixCluster: positiveInt('maxPrefixCluster'),
    exclude: stringList('exclude'),
    ignorePrefixes: stringList('ignorePrefixes'),
  };
}

module.exports = {
  DEFAULTS,
  filePrefix,
  isCohesionSourceFile,
  scanDirectory,
  evaluateNewFile,
  loadCohesionConfig,
};
