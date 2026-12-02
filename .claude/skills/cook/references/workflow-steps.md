# Unified Workflow Steps

All modes share core steps with mode-specific variations.

**Task Tool Fallback:** `TaskCreate`/`TaskUpdate`/`TaskGet`/`TaskList` are CLI-only — unavailable in VSCode extension. If they error, use `TodoWrite` for progress tracking. All workflow steps remain functional without Task tools.

## Step 0: Intent Detection & Setup

1. Parse input with `intent-detection.md` rules
2. Log detected mode: `✓ Step 0: Mode [X] - [reason]`
3. If mode=code: detect plan path, set active plan
4. Use `TaskCreate` to create workflow step tasks (with dependencies if complex)

**Output:** `✓ Step 0: Mode [interactive|auto|fast|parallel|no-test|code] - [detection reason]`

## Step 1: Research (skip if fast/code mode)

**Interactive/Auto:**
- Spawn multiple `researcher` agents in parallel
- Use `/scout ext` or `scout` agent for codebase search
- Keep reports ≤150 lines

**Parallel:**
- Optional: max 2 researchers if complex

**Output:** `✓ Step 1: Research complete - [N] reports gathered`

### [Review Gate 1] Post-Research (skip if auto mode)
- Present research summary to user
- Use `AskUserQuestion` to ask: "Proceed to planning?" / "Request more research" / "Abort"
- **Auto mode:** Skip this gate

## Step 2: Planning

**Interactive/Auto/No-test:**
- Use `planner` agent with research context
- Create `plan.md` + `phase-XX-*.md` files

**Fast:**
- Use `/plan --fast` with scout results only
- Minimal planning, focus on action

**Parallel:**
- Use `/plan --parallel` for dependency graph + file ownership matrix

**Code:**
- Skip - plan already exists
- Parse existing plan for phases

**Output:** `✓ Step 2: Plan created - [N] phases`

### [Review Gate 2] Post-Plan (skip if auto mode)
- Present plan overview with phases
- Use `AskUserQuestion` to ask: "Validate the plan or approve plan to start implementation?" - "Validate" / "Approve" / "Abort" / "Other" ("Request revisions")
  - "Validate": run `/plan validate` skill invocation
  - "Approve": continue to implementation
  - "Abort": stop the workflow
  - "Other": revise the plan based on user's feedback
- **Auto mode:** Skip this gate

## Step 3: Implementation

**IMPORTANT:**
1. `TaskList` first — check for existing tasks (hydrated by planning skill in same session)
2. If tasks exist → pick them up, skip re-creation
3. If no tasks → read plan phases, `TaskCreate` for each unchecked `[ ]` item with priority order and metadata (`phase`, `planDir`, `phaseFile`)
4. Tasks can be blocked by other tasks via `addBlockedBy`

### Model resolution (before spawning `developer` for a phase)

Read the phase's grade and pass it explicitly. Re-read per phase — a phase file can be
edited mid-cook, and the read is cheap:

```
resolvePhaseModel(<plan-dir>, <phase-file>) → { model, reason, stale }
```

| Outcome | Spawn `developer` with |
|---|---|
| `model: haiku` in frontmatter, profile fresh | `model="haiku"` |
| `model: sonnet` in frontmatter, profile fresh | `model="sonnet"` |
| `model: opus` in frontmatter, profile fresh | `model="opus"` |
| `model: fable` in frontmatter, profile fresh | `model="fable"` |
| field missing, value unrecognised, sidecar absent, or phase edited since grading | `model="opus"` |

The roster is `haiku` / `sonnet` / `opus` / `fable` — exactly the Agent tool's `model` enum,
so every tier is passed explicitly and nothing is selected by omission. A pinned version such as
`opus-4.8` is not on the roster — a phase declaring it takes the unrecognised-value row above.
A forgotten argument falls back to `developer`'s frontmatter (`opus`), not the cheapest tier.

The phase file also carries `reasoningEffort` (`low` | `medium` | `high`). **Do not try to pass it** —
the Agent tool takes `model` and not `effort`. Name it in the spawn `description` so the intent
is on the record, and treat a `high` phase as the one to read carefully before approving.

A phase whose `modelReason` contains `blocked:` carries an unverified assumption that changes
what the code should be. **Do not cook it.** Report the gate and send the phase back for
repair — no model resolves a question the plan never answered.

The fail-safe (`opus`) sits *below* the top tier, so a stale `high` phase resolves down from
fable rather than up. It sits *above* what the score bands recommend, because a band knows what
the phase costs and this branch knows nothing about it. Rationale in the resolver's header.

The session model never participates. Cook's own orchestration still runs on it — that is a
property of skills and cannot be changed — but which model writes the code is decided by the
phase file.

**Before phase 1, print the whole spawn plan and keep it in view:**

```bash
node .claude/hooks/plan-profile.cjs spawn-plan <plan-dir>
```

Copy each phase's line when you reach it. Picking a model once and reusing it across the plan
is the failure this mechanism exists to prevent, and it leaves no trace: every spawn runs
exactly what it was told, so the run looks correct while the phase files are being ignored.
Measured 0 for 40 on a real plan when the model had to be looked up per phase; 13 for 13 when
it sat in the text being followed.

Disclose the choice: the spawn `description` MUST begin with the phase file basename, followed
by the model and effort passed (`phase-02-webhook — opus/high`). That prefix is the only link
from a spawn back to a phase, and `.claude/hooks/model-audit.cjs` reads it to check afterwards
whether each phase ran on what it declared. Summarise the distribution in the end-of-turn
decisions block, per `.claude/rules/surface-silent-decisions.md`.

`code-reviewer` and `security-auditor` spawns carry **no** model override — reviewers are
pinned so a score stays comparable across cycles. `tester` takes the same model as the phase
it writes tests for, since it is implementing the same spec.

### Conformance Checklist (before writing code)

Before implementing each phase, the developer agent MUST:

1. **Read `./docs/code-standards.md`** and confirm naming, file structure, and
   error-handling patterns still match the repo.
2. **Scout adjacent code patterns** in the files being modified and follow the
   same import, logging, and error-wrapping style.
3. **Check for existing helpers** before creating new utilities so the change
   stays DRY.
4. **Verify interface contracts** so new code extends the current surface
   instead of creating a parallel one.
5. **Cross-check the plan checklist** so every file in the phase inventory is
   actually addressed.

After each file is modified:
- **Compile check:** run the relevant project compile/type-check command
- **Pattern verify:** confirm the new code matches adjacent conventions
- **Import check:** confirm no circular dependency or dead import was added

### `--tdd` Flag Behavior

When `--tdd` is active, Step 3 splits into sub-steps per phase:

```
Step 3.T: Write tests for the business behavior the change must preserve (.claude/rules/behavior-tests-only.md)
Step 3.I: Implement changes (refactor, new code)
Step 3.V: Verify all tests from 3.T still pass + compile gates
```

Tests from Step 3.T document the current behavior. If any fail after Step 3.I,
the refactor broke something and must be fixed before the workflow proceeds.

**All modes:**
- Use `TaskUpdate` to mark tasks as `in_progress` immediately.
- Execute phase tasks sequentially (Step 3.1, 3.2, etc.)
- Use `designer` for frontend
- Use `ai-multimodal` for image assets
- Run type checking after each file

**Parallel mode:**
- Utilize all tools of Claude Tasks: `TaskCreate`, `TaskUpdate`, `TaskGet` and `TaskList`
- Launch multiple `developer` agents
- When agents pick up a task, use `TaskUpdate` to assign task to agent and mark tasks as `in_progress` immediately.
- Respect file ownership boundaries
- Wait for parallel group before next

**Output:** `✓ Step 3: Implemented [N] files - [X/Y] tasks complete`

### Step 3.S: Conditional Simplify (live-diff gated)

Recompute signals from the live worktree (no hook state):

```bash
totals=$(git diff --numstat HEAD --ignore-all-space)
loc=$(echo "$totals" | awk '{s+=$1+$2} END {print s+0}')
files=$(echo "$totals" | awk 'NF{c++} END {print c+0}')
maxFile=$(echo "$totals" | awk 'BEGIN{m=0} {if ($1>m) m=$1} END {print m+0}')
modified=$(git diff --name-only HEAD)
```

Read thresholds from `.ck.json` (`simplify.threshold.{locDelta,fileCount,singleFileLoc}`),
defaulting to 400 / 8 / 200. If any threshold is breached, spawn the simplifier
scoped to the modified files:

```
Task(subagent_type="code-simplifier", prompt="Reuse existing code where possible (replace new copies with existing utils/services/hooks/components), then simplify — preserve behavior exactly: [file-list]", description="Reuse + simplify recent edits")
```

After the subagent returns, log only — never re-run or block:
- `git diff --shortstat HEAD -- [file-list]` changed → "simplifier made scoped edits"
- unchanged → "simplifier ran clean"

Skip the step entirely when `CK_SIMPLIFY_DISABLED=1` or
`.ck.json` `simplify.gate.enabled` is `false`.

**Output:** `✓ Step 3.S: Simplify [ran|skipped] - [scoped changes|clean|under threshold]`

### [Review Gate 3] Post-Implementation (skip if auto mode)
- Present implementation summary (files changed, key changes)
- Use `AskUserQuestion` to ask: "Proceed to testing?" / "Request implementation changes" / "Abort"
- **Auto mode:** Skip this gate

## Step 4: Testing (skip if no-test mode)

**All modes (except no-test):**
- Write behavior tests per `.claude/rules/behavior-tests-only.md` when `workflow.hasTests` is true or the plan assigns test work; otherwise run the existing tests
- Spawn `tester` subagent: `Task(subagent_type="tester", prompt="Run test suite", description="Run tests")`
- If failures: spawn `debugger` subagent → fix → repeat
- `debugger` runs on its own pinned model, independent of the session — see
  `.claude/rules/model-escalation.md` for the roster and why diagnosis is pinned.
- **Forbidden:** fake mocks, commented tests, changed assertions

**Output:** `✓ Step 4: Tests [X/X passed] - tester subagent invoked`

### [Review Gate 4] Post-Testing (skip if auto mode)
- Present test results summary
- Use `AskUserQuestion` to ask: "Proceed to code review?" / "Request test fixes" / "Abort"
- **Auto mode:** Skip this gate

## Step 5: Code Review

**When the change is high-risk or large-diff, or the user asked for review:**
- Spawn `code-reviewer` subagent with explicit (a-e) checks and scout/acceptance context:
  ```
  Task(subagent_type="code-reviewer",
       prompt="Review changes against these MANDATORY checks: (a) every acceptance criterion met; (b) no regression to business logic in touchpoints/blast-radius from scout; (c) no breaking changes to public contracts (signatures, schemas, APIs, env vars) unless explicitly called out; (d) follows existing patterns from scout; (e) no new lint/type/build errors anywhere. CONTEXT — scout summary: <scout-summary>; acceptance criteria: <acceptance-criteria>. Return score (X/10), critical, warnings, suggestions, and explicitly flag any side effects to trigger HARD-GATE-NO-SIDE-EFFECTS.",
       description="Code review")
  ```
- **DO NOT** review code yourself - delegate to subagent

**Interactive/Parallel/Code/No-test:**
- Interactive cycle (max 3): see `review-cycle.md`
- Requires user approval

**Auto:**
- Auto-approve only if `review-decision.json` is `PASS`, artifact validator passes, and `risk-gate.autoStopRequired` is false
- Auto-fix critical (max 3 cycles)
- Escalate to user after 3 failed cycles

**Fast:**
- Simplified review, no fix loop
- User approves or aborts

**Output:** `✓ Step 5: Review [score]/10 - [Approved|Auto-approved] - code-reviewer subagent invoked`

**Artifact gate:** Step 5 must write review artifacts from
`.claude/skills/_shared/references/workflow-artifacts.md` and run:

```bash
node .claude/hooks/workflow-artifact-gate.cjs --stage finalize --artifact-dir <artifact-dir>
```

For high-risk `--auto`, stop with AskUserQuestion before finalize/commit/ship unless `risk-gate.json` has `humanApproved: true`.

## Step 6: Finalize

**When cooking a plan:**
1. Activate `/project-management` skill — run full sync-back for [plan-path]: reconcile all completed Claude Tasks with all phase files, backfill stale completed checkboxes across every phase, then update plan.md frontmatter/table progress. Do NOT only mark current phase.
2. When the change affects what `./docs` describes, spawn:
   - `Task(subagent_type="docs-manager", prompt="Update docs for changes.", description="Update docs")`
3. Project-management sync-back MUST include:

### Status Sync (Finalize)

Use CLI commands for deterministic status updates:

```bash
# Mark completed phases
claudekit plan check <phase-id>

# Mark in-progress phases
claudekit plan check <phase-id> --start

# Revert if needed
claudekit plan uncheck <phase-id>
```

**Fallback:** If `claudekit` is not available, edit plan.md directly —
only change the Status column cell, preserve table structure.
   - Sweep all `phase-XX-*.md` files in the plan directory.
   - Mark every completed item `[ ] → [x]` based on completed tasks (including earlier phases finished before current phase).
   - Update `plan.md` status/progress (`pending`/`in-progress`/`completed`) from actual checkbox state.
   - Return unresolved mappings if any completed task cannot be matched to a phase file.
4. Use `TaskUpdate` to mark Claude Tasks complete after sync-back confirmation.
5. Onboarding check (API keys, env vars)
6. Present next steps per `.claude/rules/workflow-chaining.md` (committing is offered there as `/git`)


**Auto mode:** Continue to next phase automatically, start from **Step 3**.
**Others:** Ask user before next phase

**Output:** `✓ Step 6: Finalized - 3 subagents invoked - Full-plan sync-back completed - Committed`

## Mode-Specific Flow Summary

Legend: `[R]` = Review Gate (human approval required)

```
interactive: 0 → 1 → [R] → 2 → [R] → 3 → [R] → 4 → [R] → 5(user) → 6
auto:        0 → 1 → 2 → 3 → 4 → 5(artifact-gated auto) → 6 → next phase (stops on high risk)
fast:        0 → skip → 2(fast) → [R] → 3 → [R] → 4 → [R] → 5(simple) → 6
parallel:    0 → 1? → [R] → 2(parallel) → [R] → 3(multi-agent) → [R] → 4 → [R] → 5(user) → 6
no-test:     0 → 1 → [R] → 2 → [R] → 3 → [R] → skip → 5(user) → 6
code:        0 → skip → skip → 3 → [R] → 4 → [R] → 5(user) → 6
```

**Key difference:** `auto` mode skips human review gates only for low-risk, artifact-validated work.

## Critical Rules

- Never skip steps without mode justification
- Steps 4-6 run through subagents/skills rather than inline, so their output stays out of the main context and review stays independent of implementation.
  - Step 4: `tester` (and `debugger` if failures)
  - Step 5: `code-reviewer`
  - Step 6: `/project-management` skill, `docs-manager`, `git-manager`
- Use `TaskCreate` to create Claude Tasks for each unchecked item with priority order and dependencies (or `TodoWrite` if Task tools unavailable).
- Use `TaskUpdate` to mark Claude Tasks `in_progress` when picking up a task (skip if Task tools unavailable).
- Use `TaskUpdate` to mark Claude Tasks `complete` immediately after finalizing the task (skip if Task tools unavailable).
- All step outputs follow format: `✓ Step [N]: [status] - [metrics]`
- **VALIDATION:** If Task tool calls = 0 at end of workflow, the workflow is INCOMPLETE.
