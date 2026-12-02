#!/usr/bin/env node
'use strict';

/**
 * model-audit.cjs — did cook actually spawn each phase on the model its file declares?
 *
 * Usage:
 *   node .claude/hooks/model-audit.cjs <plan-dir>
 *
 * The resolver, the rubric and the frontmatter can all be correct and the run still costs
 * what it always did, because the one step that turns a number into money — passing `model`
 * at the spawn — is an instruction, and instructions drift. Observed on a real 14-phase plan:
 * every one of 40 spawns carried a hardcoded `opus`, including a phase whose file said
 * `sonnet`. Nothing reported it; it took reading the subagent records by hand.
 *
 * This reads those records back and says plainly which phases ran on what.
 *
 * It is a post-hoc audit, not a gate. The `SubagentStart` payload carries no model field —
 * verified: an override and a default produce byte-identical payloads apart from `agent_id` —
 * so no hook can check this at spawn time. Exit code 1 on any mismatch, so CI can fail on it.
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const { parseFrontmatter } = require('./lib/frontmatter-utils.cjs');

/** Agents whose model is pinned on purpose; an override on these is itself a finding. */
const PINNED = new Set(['code-reviewer', 'security-auditor']);

function phaseKey(name) {
  const m = String(name).match(/phase-(\d+)/i);
  return m ? `phase-${m[1]}` : null;
}

/**
 * Match a spawn to a phase of THIS plan.
 *
 * `phase-01` alone is not enough: every plan has one, and an audit that keyed on it happily
 * attributed an observability migration from eight days earlier to this plan's phase 01 and
 * reported a mismatch that never happened. So a bare number only counts when the spawn is
 * newer than the plan itself; a description naming the phase slug counts whenever it appears.
 */
function matchPhase(description, declared, since, spawnedAt) {
  const text = String(description).toLowerCase();
  for (const [key, info] of Object.entries(declared)) {
    const slug = info.file.replace(/\.md$/i, '').toLowerCase();
    if (text.includes(slug)) return key;
  }
  if (spawnedAt < since) return null;
  const key = phaseKey(description);
  return key && declared[key] ? key : null;
}

/** Declared model per phase, keyed `phase-NN`. */
function readDeclared(planDir) {
  const declared = {};
  if (!fs.existsSync(planDir)) return declared;
  for (const file of fs.readdirSync(planDir)) {
    if (!/^phase-\d+.*\.md$/i.test(file)) continue;
    const fm = parseFrontmatter(fs.readFileSync(path.join(planDir, file), 'utf8')) || {};
    const key = phaseKey(file);
    if (!key) continue;
    declared[key] = {
      file,
      model: (fm.model || '').replace(/^["']|["']$/g, '') || null,
      effort: (fm.reasoningEffort || '').replace(/^["']|["']$/g, '') || null,
    };
  }
  return declared;
}

/**
 * Session record directories for the current project.
 * The directory name encodes the cwd with separators flattened, and its case has been seen
 * to vary between sessions, so match without it.
 */
function sessionDirs(cwd) {
  const root = path.join(os.homedir(), '.claude', 'projects');
  if (!fs.existsSync(root)) return [];
  const slug = cwd.replace(/[:\\/]/g, '-').toLowerCase();
  return fs
    .readdirSync(root)
    .filter((d) => d.toLowerCase() === slug)
    .map((d) => path.join(root, d));
}

/** Every recorded subagent spawn: what was asked for, and what actually ran. */
function readSpawns(cwd) {
  const spawns = [];
  for (const dir of sessionDirs(cwd)) {
    for (const session of fs.readdirSync(dir)) {
      const subagents = path.join(dir, session, 'subagents');
      if (!fs.existsSync(subagents)) continue;
      for (const entry of fs.readdirSync(subagents)) {
        if (!entry.endsWith('.meta.json')) continue;
        const metaPath = path.join(subagents, entry);
        let meta;
        try {
          meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
        } catch {
          continue;
        }
        spawns.push({
          agentType: meta.agentType || '?',
          requested: meta.model || null,
          description: meta.description || '',
          ran: actualModel(metaPath.replace(/\.meta\.json$/, '.jsonl')),
          at: fs.statSync(metaPath).mtimeMs,
        });
      }
    }
  }
  return spawns.sort((a, b) => a.at - b.at);
}

/**
 * Roster name for a fully resolved model id.
 *
 * The plain rule — drop everything from the first digit — would collapse `claude-opus-4-8`
 * and `claude-opus-5` into the same name `opus`. Opus 4.8 is not on the roster, so a spawn
 * that ran on it (a stale agent frontmatter pin, say) keeps its own name and reports as a
 * mismatch against an `opus` phase instead of passing as one.
 */
function tierOf(id) {
  const bare = String(id).replace(/^claude-/, '');
  if (/^opus-4-8\b/.test(bare)) return 'opus-4.8';
  return bare.replace(/-\d.*$/, '').replace(/-5$/, '');
}

/** The fully resolved model id the transcript records, shortened to a tier name. */
function actualModel(jsonlPath) {
  try {
    const m = fs.readFileSync(jsonlPath, 'utf8').match(/"model":"([^"]+)"/);
    if (!m) return null;
    return tierOf(m[1]);
  } catch {
    return null;
  }
}

function audit(planDir, cwd) {
  const declared = readDeclared(planDir);
  const phases = Object.keys(declared).sort();
  if (phases.length === 0) {
    process.stdout.write('no-phase-files\n');
    return 0;
  }

  // Anything older than the plan cannot belong to it.
  const since = Math.min(
    ...phases.map((k) => fs.statSync(path.join(planDir, declared[k].file)).mtimeMs)
  );

  const spawns = readSpawns(cwd);
  const implementers = spawns.filter((s) => s.agentType === 'developer' || s.agentType === 'tester');

  const rows = [];
  const unmapped = [];
  for (const s of implementers) {
    const key = matchPhase(s.description, declared, since, s.at);
    if (!key) {
      if (s.at >= since) unmapped.push(s);
      continue;
    }
    rows.push({ key, want: declared[key].model, got: s.ran, agent: s.agentType, desc: s.description });
  }

  // Only `developer` is handed the phase's model at spawn; `tester` keeps its own tier from
  // `model-escalation.md`. Judging a tester spawn against the phase grade measures a value
  // nobody sets — it happened to agree while every opus was the same opus, and stopped
  // agreeing the moment `opus-4.8` became a separate tier. Its rows still print, unflagged.
  const graded = (r) => r.agent === 'developer';
  const mismatched = rows.filter((r) => graded(r) && r.want && r.got && r.want !== r.got);
  const overridden = spawns.filter((s) => PINNED.has(s.agentType) && s.requested);

  process.stdout.write(`Model audit — ${path.basename(planDir)}\n`);
  for (const key of phases) {
    const mine = rows.filter((r) => r.key === key);
    const want = declared[key].model || '(none)';
    if (mine.length === 0) {
      process.stdout.write(`  ${key}  want ${want.padEnd(7)} — no spawn recorded\n`);
      continue;
    }
    for (const r of mine) {
      const flag = graded(r) && r.want && r.got && r.want !== r.got ? '  MISMATCH' : '';
      process.stdout.write(`  ${key}  want ${want.padEnd(7)} ran ${(r.got || '?').padEnd(7)} ${r.agent}${flag}\n`);
    }
  }

  if (unmapped.length) {
    process.stdout.write(
      `\n${unmapped.length} implementer spawn(s) name no phase, so they cannot be audited:\n`
    );
    for (const s of unmapped.slice(0, 10)) {
      process.stdout.write(`  ${s.agentType} ran ${s.ran || '?'} — "${s.description.slice(0, 60)}"\n`);
    }
    process.stdout.write('Name the phase file in the spawn description to make these checkable.\n');
  }

  if (overridden.length) {
    process.stdout.write(
      `\n${overridden.length} pinned reviewer spawn(s) carried a model override:\n`
    );
    for (const s of overridden.slice(0, 5)) {
      process.stdout.write(`  ${s.agentType} requested ${s.requested} — "${s.description.slice(0, 50)}"\n`);
    }
    process.stdout.write('Reviewers are pinned so a score stays comparable across cycles.\n');
  }

  if (mismatched.length) {
    process.stdout.write(`\n${mismatched.length} phase(s) ran on a model their file did not declare.\n`);
    return 1;
  }
  const auditable = rows.filter(graded);
  if (auditable.length === 0) {
    // Saying "everything matched" here would be a clean bill of health for a check that never
    // ran. Nothing was verified, and that is a different result from nothing being wrong.
    process.stdout.write('\nNothing could be audited — no developer spawn named a phase of this plan.\n');
    return 0;
  }
  process.stdout.write(`\nAll ${auditable.length} audited spawn(s) matched their phase.\n`);
  return 0;
}

function main() {
  const planDir = process.argv[2];
  if (!planDir) {
    process.stderr.write('usage: model-audit.cjs <plan-dir>\n');
    process.exit(1);
  }
  process.exit(audit(path.resolve(planDir), process.env.CK_AUDIT_CWD || process.cwd()));
}

// Only when run as a command. `cook-state.cjs` requires this file for its per-phase drift
// warning, and a module that audits on import would print a report every time it is loaded.
if (require.main === module) {
  // An audit must never take a session down with it.
  try {
    main();
  } catch (err) {
    process.stderr.write(`[model-audit] ${err.message}\n`);
    process.exit(1);
  }
}

module.exports = { readDeclared, readSpawns, matchPhase, phaseKey, actualModel, audit };
