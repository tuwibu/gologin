# Package Cohesion Check (workflow step 5b)

Runs after step 5 (Plan Documentation), before red-team, so red-team / validate / 7b profiling see a plan that already contains any split phase. Skip entirely when no phase creates code files. Rule: `.claude/rules/package-cohesion.md`. Decision logic lives in the scan CLI — do not re-implement thresholds here.

## Procedure

1. List the distinct destination directories of every `Create:` code file across all phases.
2. For each directory run:
   ```bash
   node .claude/hooks/package-cohesion-scan.cjs scan <dir> --json
   ```
   Output: `{sourceFileCount, overThreshold, clusters:[{prefix,count,files}], disabled, ...}`.
   Exit 2 because the dir does not exist yet → not crowded; write `## Package placement` as normal.
   Exit 2 because the dir does not exist yet → not crowded; write `## Package placement` as normal.
   `disabled`, excluded dir, or `overThreshold: false` → only record `## Package placement` = that directory in the phase. Done for this dir.
3. `overThreshold: true` → insert `phase-0N-split-<pkg>-package.md` BEFORE the first feature phase touching `<dir>`. Renumber later phases, update `dependencies` (feature phase depends on the split phase) and the phase list in `plan.md`.
4. Split phase scope: only the clusters (>= threshold) that the feature's new files will join (match by prefix). If the dir is over threshold on file count only and no cluster matches the new files, move only the largest cluster. Remaining clusters are NOT planned — add one line to `plan.md`: `Đề xuất ngoài phạm vi: chạy /restructure <dir>`. The split phase may exceed the 8 code-file limit (mechanical bulk move) — state the reason in its Overview.
5. Split phase template:
   - **Overview**: why + scan numbers (`sourceFileCount`, cluster prefix/count).
   - **Todo**: move the cluster into `<dir>/<prefix>/`, export symbols the remaining code needs, update imports.
   - **`## Verification`**: the project's existing compile + test (e.g. `go build ./... && go test ./<dir>/...`; `tsc --noEmit && <test cmd>`). No tests → `none possible — <why>` per `.claude/rules/phase-verification-gate.md`.
   - Own commit before the feature phase: `refactor(<pkg>): split <prefix> into sub-package`.
   - Go: the child package must not import its parent; an import cycle → stop and ask the user.
6. Force the split phase to opus at **step 7b**, right after `node .claude/hooks/plan-profile.cjs profile <plan-dir>`, for every `phase-*-split-*-package.md`:
   ```bash
   node .claude/hooks/plan-profile.cjs set-model <plan-dir> <split-phase-file> opus
   ```
   Syntax: `.claude/hooks/plan-profile.cjs:386`, handler `.claude/hooks/plan-profile.cjs:403-406`. Not at 5b: `set-model` needs `.plan-profile.json`, which only exists after `profile`. Do not use `--stdin-raises`: it only feeds scoring dimensions, it does not change the model.
7. Feature phase: `## Package placement` points to the new sub-package (`<dir>/<prefix>/`).

## Fallback

A planner that skips this step is still caught later by the cook-time cohesion hook warning.
