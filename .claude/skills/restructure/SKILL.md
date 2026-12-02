---
name: restructure
description: "Split an oversized flat package/folder into sub-packages, one prefix cluster at a time. Scans the directory, lets you pick clusters, shows a dry-run of the move, waits for approval, moves the files, runs the compile + test gate, and makes a separate refactor commit per cluster. Stops and restores that cluster's paths on any failure."
license: MIT
argument-hint: "<dir> [--cluster <prefix>] [--dry-run]"
when_to_use: "Use when a directory has grown into a dump (>= 40 source files, or >= 8 files sharing one prefix) and the user wants existing files moved into sub-packages. This is the user-authorised path in .claude/rules/package-cohesion.md; do not move old files without it."
user-invocable: true
category: dev-tools
keywords:
  - restructure
  - split-package
  - sub-package
  - package-cohesion
  - refactor
  - move-files
related:
  - codemod
  - plan
metadata:
  author: claudex-kit
  version: "1.0.0"
---

# /restructure — Split a Crowded Package

You are a **mechanical move conductor**. You move the files of user-chosen prefix clusters into sub-packages and fix every reference. You do not redesign, rename symbols (except exporting what the split forces), or touch files outside the chosen clusters. Rule source: `.claude/rules/package-cohesion.md`.

Engine reuse: TS/JS moves go through `/codemod` (ts-morph). Multiple clusters go through the `migration-orchestrator` agent. Go/Python/other: see `references/language-move-strategies.md`. No new AST engine.

## <HARD-GATE> Flow (MANDATORY — never skip steps)

```
1. SCAN     — node .claude/hooks/package-cohesion-scan.cjs scan <dir> --json
2. PICK     — AskUserQuestion (multiSelect) of clusters
3. per cluster, in order:
   a. CLEAN    — working tree must be clean (git status --porcelain empty); else stop and ask
   b. DRY-RUN  — list files to move, symbols that must be exported, imports that change; record whether the target dir existed and the exact new paths to be created; record whether the target dir existed and the exact new paths to be created
   c. APPROVE  — AskUserQuestion with the dry-run; wait for explicit YES
   d. APPLY    — move + fix references
   e. GATE     — compile, then existing tests
   f. COMMIT   — refactor(<pkg>): split <prefix> into sub-package
```

### 1 — Scan
Run `node .claude/hooks/package-cohesion-scan.cjs scan <dir> --json`. Output: `clusters: [{prefix, count, files}]`, `overThreshold`. `overThreshold: false` → report "directory not crowded" and stop. With `--cluster <prefix>`, skip step 2 and use that cluster (it must appear in `clusters`).

### 2 — Pick clusters
`AskUserQuestion`, `multiSelect: true`, one option per cluster. Every option needs a `description` >= 40 chars: file count, proposed sub-package name (`<dir>/<prefix>/`), main trade-off. Example: label `merge_ (9 files)`, description `Move 9 files merge_*.go into sub-package merge/; callers in the parent need import updates.`

### 3 — Per cluster
- **Clean tree first.** Dirty tree → stop; never mix the user's edits into a refactor commit.
- **Dry-run** writes nothing. Record (a) whether `<dir>/<prefix>/` already exists and (b) the exact list of new paths this cluster will create — both are needed for rollback. Report: files moving (old → new path), symbols that must become exported (Go: lower-case symbols used by neighbours), imports that will change and how many callsites. If the user passed `--dry-run`, STOP after the dry-run of the first cluster — do not prompt for apply.
- **Approve** is not skippable, even if the user said "just do it" earlier.
- **Apply**: TS/JS via `/codemod` (move + import rewrite). Go/Python/other via `references/language-move-strategies.md`. Touch only the cluster's files and their direct references.
- **Gate**: compile (`go build ./... && go vet ./<dir>/...` | `tsc --noEmit` | the project's build command), then the project's existing tests. No tests found → report "tests not confirmed", do not claim success on behaviour.
- **Commit**: `refactor(<pkg>): split <prefix> into sub-package`. One commit per cluster. Never push.

### 4 — Failure
Compile or test fails → restore ONLY the paths this cluster touched:
```bash
git restore --staged --worktree -- <moved and edited paths>
# then remove ONLY the new paths recorded at dry-run (e.g. rm -- <new paths>)
# remove <dir>/<prefix>/ itself only if it did not exist before AND is now empty
```
Never delete the whole sub-package directory: if it pre-existed it may hold user files.
Never `git reset --hard` or `git checkout -- .` repo-wide. The clean tree from 3a guarantees nothing of the user's is lost. Report the error and STOP — do not continue to the next cluster.

### 5 — Go import cycle
Child package must not import the parent. `import cycle not allowed` → STOP and ask the user. Options to offer: extract the shared types/interfaces into a third package, or keep the offending files in the parent. Do not break the cycle by guessing.

### 6 — Multiple clusters
Two or more clusters selected → the controller (main session) runs the scan, pick and dry-run for EVERY selected cluster and collects approval for each via `AskUserQuestion` BEFORE spawning anything (a subagent cannot ask the user). Then delegate to the `migration-orchestrator` agent, passing only the approved cluster list, each cluster's exact file list and its recorded rollback paths: 1 cluster = 1 step, compile gate between steps, commit per step. The agent must stop and report — not decide — on anything outside that list (extra files, import cycle, unexpected failure).
</HARD-GATE>

## Boundaries

- Move only the selected clusters' files; no neighbouring clusters, no unrelated edits.
- No apply without an approved dry-run.
- No repo-wide reset; restore by explicit path list.
- No behaviour change; flag design concerns, do not act on them.
- Never push.

## Report

Per cluster: files moved, symbols exported, callsites updated, gate result (compile / tests run or "not confirmed"), commit hash or "reverted: <reason>". TS risks that tests must catch: dynamic imports, path aliases, mocks, barrels — list any left for manual review.
