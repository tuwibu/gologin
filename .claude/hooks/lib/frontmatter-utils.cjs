'use strict';

/**
 * frontmatter-utils.cjs
 *
 * Flat `key: value` frontmatter parsing and editing, shared by every hook that
 * touches a markdown block. Hoisted from epic-state.cjs and validate-kit.cjs,
 * which carried byte-identical copies of the parser and neither could write.
 *
 * Deliberately not a YAML implementation. These blocks are flat key/value pairs;
 * values are returned as raw trimmed strings and written back verbatim, so the
 * caller owns quoting and type coercion. That is what makes an edit round-trip
 * without reformatting lines it did not touch.
 *
 * Exports:
 *   parseFrontmatter(content)        → object | null
 *   updateFrontmatter(content, patch) → string
 */

const FRONTMATTER_RE = /^---\r?\n([\s\S]*?)\r?\n---/;

/**
 * Parse a flat frontmatter block.
 * Splits each line on its FIRST colon, so values may contain colons.
 * Lines without a colon are skipped.
 *
 * @param {string} content - full file text
 * @returns {Record<string,string>|null} null when there is no frontmatter block
 */
function parseFrontmatter(content) {
  const match = String(content).match(FRONTMATTER_RE);
  if (!match) return null;
  const fm = {};
  for (const line of match[1].split(/\r?\n/)) {
    const sep = line.indexOf(':');
    if (sep === -1) continue;
    const key = line.slice(0, sep).trim();
    const val = line.slice(sep + 1).trim();
    if (key) fm[key] = val;
  }
  return fm;
}

/**
 * A file written on Windows and read back through git may use either ending.
 * Rewriting a CRLF file with bare LF corrupts every untouched line in the diff.
 */
function detectEol(text) {
  return text.includes('\r\n') ? '\r\n' : '\n';
}

/**
 * Merge `patch` into the frontmatter block and return the new file text.
 *
 * - Existing keys are replaced in place; declaration order is preserved.
 * - New keys are appended to the end of the block.
 * - Lines without a colon (blank lines, stray text) are passed through.
 * - The body below the block is untouched.
 * - Values are written verbatim — pass a quoted string if the value needs quotes.
 * - When the file has no frontmatter, a block is created above the content.
 * - An empty patch returns the input unchanged, so a no-op edit never rewrites a file.
 *
 * @param {string} content - full file text
 * @param {Record<string,string|number>} patch
 * @returns {string}
 */
function updateFrontmatter(content, patch) {
  const text = String(content);
  const keys = Object.keys(patch || {});
  if (keys.length === 0) return text;

  const eol = detectEol(text);
  const match = text.match(FRONTMATTER_RE);

  if (!match) {
    const block = keys.map((k) => `${k}: ${patch[k]}`).join(eol);
    return `---${eol}${block}${eol}---${eol}${text}`;
  }

  const pending = new Set(keys);
  const lines = match[1].split(/\r?\n/).map((line) => {
    const sep = line.indexOf(':');
    if (sep === -1) return line;
    const key = line.slice(0, sep).trim();
    if (!pending.has(key)) return line;
    pending.delete(key);
    return `${key}: ${patch[key]}`;
  });

  for (const key of keys) {
    if (pending.has(key)) lines.push(`${key}: ${patch[key]}`);
  }

  const rebuilt = `---${eol}${lines.join(eol)}${eol}---`;
  return text.slice(0, match.index) + rebuilt + text.slice(match.index + match[0].length);
}

/**
 * The document below the frontmatter block, or the whole text when there is none.
 *
 * Callers hash this to decide whether a file's *content* changed, as distinct from
 * its metadata. Editing only frontmatter — say, overriding a generated field by hand —
 * must not read as a content change, or the generator will clobber the override.
 *
 * @param {string} content
 * @returns {string}
 */
function stripFrontmatter(content) {
  const text = String(content);
  const match = text.match(FRONTMATTER_RE);
  if (!match) return text;
  // The regex stops at the closing `---`, so what follows is that line's terminator
  // plus any blank separator lines. Drop them all: leading whitespace between the
  // block and the first real line is layout, not content.
  return text.slice(match.index + match[0].length).replace(/^(\r?\n)+/, '');
}

/**
 * Stable identity for a document's content, ignoring its frontmatter.
 *
 * Shared by the writer that records it and the reader that checks it, so the two can
 * never disagree about whether a file changed. Truncated because this is a change
 * detector, not a security boundary.
 *
 * @param {string} content
 * @returns {string} 16 hex chars
 */
function bodyHash(content) {
  return require('crypto')
    .createHash('sha256')
    .update(stripFrontmatter(content))
    .digest('hex')
    .slice(0, 16);
}

module.exports = { parseFrontmatter, updateFrontmatter, stripFrontmatter, bodyHash };
