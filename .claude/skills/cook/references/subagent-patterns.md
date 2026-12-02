# Subagent Patterns

Standard patterns for spawning and using subagents in cook workflows.

## Task Tool Pattern
```
Task(subagent_type="[type]", prompt="[task description]", description="[brief]")
```

## Research Phase
```
Task(subagent_type="researcher", prompt="Research [topic]. Report ≤150 lines.", description="Research [topic]")
```
- Use multiple researchers in parallel for different topics
- Keep reports ≤150 lines with citations

## Scout Phase
```
Task(subagent_type="scout", prompt="Find files related to [feature] in codebase", description="Scout [feature]")
```
- Use `/scout ext` (preferred) or `/scout` (fallback)

## Planning Phase
```
Task(subagent_type="planner", prompt="Create implementation plan based on reports: [reports]. Save to [path]", description="Plan [feature]")
```
- Input: researcher and scout reports
- Output: `plan.md` + `phase-XX-*.md` files

## UI Implementation
```
Task(subagent_type="designer", prompt="Implement [feature] UI per ./docs/design-guidelines.md", description="UI [feature]")
```
- For frontend work
- Follow design guidelines

## Implementation
```
Task(subagent_type="developer", model="[resolved]",
     prompt="Implement [phase-file]. File ownership: [files]. SCOPE — MANDATORY: only touch files listed in this phase's Related Code Files. No renames of working symbols, no reformatting, no re-sorting imports, no extracting or inlining functions, no rewriting working code into a nicer idiom, no comment rewording on lines you were not asked to change. Every changed line must trace to a Todo item. Out-of-scope findings: list them under 'Đề xuất ngoài phạm vi' in your report and do NOT fix them. STUCK — 5 consecutive verify runs without improving the metric: stop, return BLOCKED with a Stuck diagnosis. Never defer the remainder as debt.",
     description="[phase-file-basename] — [resolved]/[effort]")
```
- **The SCOPE clause is not optional and not paraphrasable.** A `developer` that was not given
  it will tidy what it reads — rename a variable, re-sort imports, extract a helper — and the
  result is a diff the user has to review line by line to confirm a three-line change did not
  break anything. The subagent is not being careless; nobody told it the boundary.
- Verify at the finalize gate: `git diff --stat` against the phase's Related Code Files. A file
  in the diff that the phase never named is out-of-scope work — surface it and offer to revert
  it, rather than shipping it under the phase's name.
- Contract: `CLAUDE.md` → "NO UNSOLICITED REFACTOR", and the cook `HARD-GATE-NO-UNSOLICITED-REFACTOR`.

## Testing
```
Task(subagent_type="tester", prompt="Run test suite for plan phase [phase-name]", description="Test [phase]")
```
- Must achieve 100% pass rate

## Debugging
```
Task(subagent_type="debugger", prompt="Analyze failures: [details]", description="Debug [issue]")
```
- Use when tests fail
- Provides root cause analysis

## Code Review
```

Write reviewer output into `review-decision.json` using
`.claude/skills/_shared/references/workflow-artifacts.md`. Score is advisory.

## Adversarial Validation
```
Task(subagent_type="code-reviewer",
     prompt="Adversarial validation for [phase]. Disprove implementation claims only. Check acceptance coverage, regression reachability, public contracts, and verification proof. Forbidden: style polish and broad rewrite suggestions. Return JSON-ready fields for adversarial-validation.json: decision, disprovenClaims[], unverifiedClaims[], missingProof[], reachableRegressions[].",
     description="Adversarial validate [phase]")
```
- Trigger for `--auto`, high-risk surfaces, large diffs, and ship/push/PR/deploy.
- Do not average reviewers. Any evidenced critical issue blocks.

## Domain-Risk Review
```
Task(subagent_type="code-reviewer",
     prompt="Domain-risk review for [auth|secrets|payments|db|api|deploy|filesystem|production-config]. Return risks to risk-gate.json and blocking findings only.",
     description="Domain-risk review")
```
- Trigger only when the touched files affect the named domain.
- Keep findings tied to file/line evidence and required verification.
Task(subagent_type="code-reviewer",
     prompt="Review changes for [phase] against these MANDATORY checks: (a) every acceptance criterion met; (b) no regression to business logic in touchpoints/blast-radius from scout; (c) no breaking changes to public contracts (signatures, schemas, APIs, env vars) unless explicitly called out; (d) follows existing patterns from scout; (e) no new lint/type/build errors anywhere. CONTEXT — scout summary: <scout-summary>; acceptance criteria: <acceptance-criteria>. Return score (X/10), critical, warnings, suggestions, and explicitly flag any side effects to trigger HARD-GATE-NO-SIDE-EFFECTS.",
     description="Review [phase]")
```

## Conditional Simplify
```
Task(subagent_type="code-simplifier", prompt="Reuse existing code where possible (replace new copies with existing utils/services/hooks/components), then simplify — preserve behavior exactly: [file-list]", description="Reuse + simplify recent edits")
```
- Trigger when live `git diff --numstat HEAD --ignore-all-space` breaches any
  `simplify.threshold` from `.ck.json` (defaults: 400 LOC / 8 files / 200 single-file LOC)
- Scope the prompt to `git diff --name-only HEAD`
- Verify with `git diff --shortstat HEAD -- [file-list]` before/after the subagent;
  do not rely on the agent's prose summary
- Skip when `CK_SIMPLIFY_DISABLED=1` or `.ck.json` `simplify.gate.enabled=false`

## Project Management
When cooking a plan, activate the `/project-management` skill at Finalize (a skill, not a subagent):
> Run full sync-back in [plan-path]: reconcile completed tasks with all phase files, backfill stale completed checkboxes across all phases, update plan.md status/progress, and report unresolved mappings.

## Documentation
```
Task(subagent_type="docs-manager", prompt="Update docs for [phase]. Changed files: [list]", description="Update docs")
```

## Git Operations
```
Task(subagent_type="git-manager", prompt="Stage and commit changes with conventional commit message", description="Commit changes")
```

## Parallel Execution
```
Task(subagent_type="developer", model="[resolved]",
     prompt="Implement [phase-file] with file ownership: [files]. SCOPE — MANDATORY: only touch files listed in this phase's Related Code Files. No renames of working symbols, no reformatting, no re-sorting imports, no extracting or inlining functions, no rewriting working code into a nicer idiom, no comment rewording on lines you were not asked to change. Every changed line must trace to a Todo item. Out-of-scope findings: list them under 'Đề xuất ngoài phạm vi' in your report and do NOT fix them. STUCK — 5 consecutive verify runs without improving the metric: stop, return BLOCKED with a Stuck diagnosis. Never defer the remainder as debt.",
     description="[phase-file-basename] — [resolved]/[effort]")
```
- Launch multiple for parallel phases
- The SCOPE clause matters more here, not less: parallel agents that tidy shared files collide,
  and the conflict shows up as a merge problem nobody asked for
- Include file ownership boundaries

### Resolving the model — read the spawn plan first, before phase 1

**MANDATORY first action when cooking a plan directory**, before loading any phase:

```bash
node .claude/hooks/plan-profile.cjs spawn-plan <plan-dir>
```

It prints one line per phase, ready to copy:

```
  model="opus"    description="phase-03-nekodrama-language — opus/high"
  model="sonnet"  description="phase-12-envelope-source — sonnet/medium"
  model="haiku"   description="phase-07-rename-helpers — haiku/low"
```

Keep that table in view and copy the line for each phase as you reach it.

Pass `model` on every spawn, `haiku` and `sonnet` included — a forgotten argument does not land
on the cheapest model, it falls back to `developer`'s frontmatter (`opus`). The `description`
names the tier so `model-audit.cjs` can check it.

**Why a table rather than a lookup per phase.** The earlier instruction said to resolve the
model immediately before each spawn, and a real 14-phase run scored 0 for 40: it picked `opus`
once and reused it, including for a phase declaring `sonnet` and a `docs-manager` whose tier
is `haiku`. Every spawn faithfully ran what it was told — the resolver was simply never
consulted, because consulting it meant remembering to reopen a file fourteen times.

The same user's hand-written prompt put the model in the phase heading itself — *"PHASE 1 —
SCOUT (dùng Sonnet)"* — and scored 13 for 13 across sonnet and fable spawns. Nothing about the
mechanism differed. What differed is whether the model was **in front of you at the moment you
spawned**, or behind a lookup. This command puts it in front of you, once.

For a single phase, or to double-check one mid-run:

```bash
node -e "console.log(JSON.stringify(require('./.claude/hooks/lib/phase-model-resolver.cjs').resolvePhaseModel('<plan-dir>','<phase-file>')))"
```

Anything the resolver cannot prove comes back as `opus` — Opus 5, one notch above what the
score bands recommend, because a band knows what the phase costs and this branch does not. A phase whose line says `BLOCKED`
carries an unverified assumption — send it back for repair, do not cook it. Full contract:
`.claude/rules/model-escalation.md`.

**The `description` MUST start with the phase file basename** (`phase-12-envelope-source`).
It is the only field linking a spawn back to a phase, so it is what makes the choice checkable
afterwards — `.claude/hooks/model-audit.cjs` reads it, and a description like
"Implement source envelope" is unauditable. Follow it with the model and effort actually
passed, which satisfies the disclosure rule in `surface-silent-decisions.md`.

**Do not override `code-reviewer` or `security-auditor`.** They are pinned so a score stays
comparable across cycles (`model-escalation.md`); passing `model` to them changes the
instrument mid-measurement.

### Running the phase's own verification

`spawn-plan` prints a `verify:` line under any phase that declares one. Run it after the compile
gate, then report the result when marking the phase done:

```bash
node .claude/hooks/check-doc-citations.cjs plans/<plan>/output-*.md; echo $?
node .claude/hooks/cook-state.cjs update <plan-dir> <phase> --verified <exit-code> --tool-calls <n> --duration-ms <ms>
```

Metrics: sum `tool_uses` / `duration_ms` over every developer spawn of the phase (escalations included) from the Agent `<usage>` block.

Omitting `--verified` on a phase that declared a command produces a warning, not a block —
the same shape as the model-drift warning. A phase whose line reads
`F=n, no verification declared` was required to have one and does not: say so at the end of the
phase rather than silently proceeding. Contract: `.claude/rules/phase-verification-gate.md`.

### When a phase hits a question only the user can answer

The `developer` has no way to ask. Do not let it guess, and do not answer for it — a phase that
needs a product decision must surface one. Resume rather than re-spawn:

```
Agent(...)                     → Status: NEEDS_CONTEXT + the question + an agentId
AskUserQuestion(...)           → the subagent's question and options, passed through
SendMessage(to: <agentId>, …)  → the answer AND the reason; the agent continues where it stopped
```

Re-spawning with the answer appended pays again for every file the first agent read. Measured:
a resumed phase made one tool call — the `Write` it had been stopped before reaching — and
re-read nothing. Full contract: `.claude/rules/orchestration-protocol.md`.

### When a developer is stuck

A `developer` that hit the stuck rule returns `BLOCKED` + `### Stuck diagnosis` (approaches tried,
where the failure sits, hypothesis). That is a **technical** dead end, not a missing product
decision: do not `SendMessage` it (its context is the bloated part) — spawn a **fresh** agent.
Keep a stuck counter per phase (resets on the next phase):

| Stuck # | Action |
|---|---|
| 1 | Fresh `developer` — on `opus` if the phase ran on `haiku`/`sonnet` (the stuck is evidence it scored too low; say so in the `description`), otherwise the same resolved model. Prompt = phase spec + the Stuck diagnosis + "do not repeat the approaches listed". |
| 2 | `debugger` with both diagnoses → root cause. Then a fresh `developer` implements that finding. |
| 3 | `AskUserQuestion` summarising the diagnoses; every option carries a real `description` (`decision-prompt-visibility.md`). |

- No debt path: the remainder is never deferred or written up as follow-up. The phase is marked done
  in `cook-state update` only after its verify passes.
- Pass the count: `cook-state.cjs update <plan-dir> <phase> --verified <exit-code> --stuck <n>`.
- vs `NEEDS_CONTEXT` (product question → resume the same agent via `SendMessage`, above).

### Verifying afterwards

```bash
node .claude/hooks/model-audit.cjs <plan-dir>
```

Prints declared-vs-actual per phase and exits non-zero on a mismatch. Post-hoc only: the
`SubagentStart` payload carries no model field, so nothing can check this at spawn time.
