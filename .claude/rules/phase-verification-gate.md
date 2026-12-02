# Phase Verification Gate

A phase whose output nothing checks can be wrong for free. This rule says which phases must
declare their own check, what the check has to be, and what happens when it is missing.

## The gap it closes

Cook gates each phase on compilation, and `/test` covers code that has tests. Between them they
cover most implementation work. They do not cover a phase that produces analysis, documentation,
a decision write-up, or SQL that will not execute until production — that work compiles
trivially, has no tests, and reads authoritative whether or not it is true.


## When a phase MUST declare a verification

**Dimension F ≥ 2** — "how quietly this can be wrong", scored from file structure by
`.claude/hooks/lib/phase-rubric-signals.cjs` and recorded in `.plan-profile.json` under
`phases[<file>].breakdown.F`.

F is the right trigger because it is exactly the question this rule answers: F low means a
mistake announces itself (the build breaks, a test goes red), F high means it does not. A phase
below the threshold needs nothing — adding a check there buys a no-op.

The threshold lives in `SILENT_FAILURE_MIN` in `.claude/hooks/lib/phase-verification.cjs`, not
in `.ck.json`.

## What the block looks like

````markdown
## Verification

```bash
node .claude/hooks/check-doc-citations.cjs plans/<plan-dir>/output-*.md
```

Fails when: a citation names a file that does not exist, or a line past the end of one.
````

Rules for the command:

- **It must exit non-zero when the work is wrong.** That is the whole contract.
- **State what makes it fail**, in one line. A command whose author cannot say what would fail
  it is a command that fails nothing — the equivalent of a test with no assertion. This sentence
  is the only defence against that, so it is not optional.
- Prefer a script to an agent. `check-doc-citations.cjs` costs no tokens and does not have
  opinions. Reach for a subagent only when no mechanical check exists.

When there is genuinely nothing to run:

```markdown
## Verification

none possible — <why>. <what a reader should treat as unconfirmed>
```

This is an accepted answer, not a failure. It is recorded so that nobody can later assume the
phase was checked. `spawn-plan` and `cook-state` both surface it.

## The three layers

Mirrors the structure that fixed per-phase model drift, for the same reason: a rule nobody is
reminded of at the moment of acting is a rule that scores zero.

| Layer | Behaviour |
|---|---|
| `/plan` | Writes the `## Verification` block into every phase scoring F ≥ 2 |
| `plan-profile.cjs spawn-plan` | Prints each phase's verify command under its spawn line, and flags `F=n, no verification declared` where one is missing |
| `cook-state.cjs update … --verified <exit-code>` | Warns when a required block is absent, when a declared command was never reported as run, and when it ran and failed |

Cook runs the command after the phase's compile gate, then passes the result:

```bash
node .claude/hooks/check-doc-citations.cjs plans/<plan>/output-*.md; echo $?
node .claude/hooks/cook-state.cjs update <plan-dir> <phase> --verified <exit-code>
```

## Warn, never block

Every layer warns. None blocks, for the same reason the model-drift warning does not: a
verification command can fail to run for reasons that have nothing to do with the work — wrong
shell, missing tool, a phase legitimately finished by hand — and wedging a fourteen-phase plan
over that costs more than the drift it is looking for.

The goal is not to make it impossible to skip. It is to make it impossible to skip *quietly*.

## What this rule does NOT do

- **It does not add a verify phase to every plan.** A phase written by the same planner and
  executed by another agent reading the same phase files has correlated blind spots: it
  re-derives the same misunderstanding and then confirms it. That is a rubber stamp, not a
  check. Use a verify phase only where no mechanical check exists — and when you do, prompt it
  to *refute* ("find three things wrong here; assume there are"), never to confirm.
- **It does not replace `code-reviewer`.** Review reads the diff for defects; this checks the
  output against ground truth. Both, on high-risk phases.
- **It does not promise correctness.** `check-doc-citations.cjs` proves a cited line exists, not
  that it says what the document claims. Narrow checks honestly described beat broad ones that
  quietly assume.

## Related

- `.claude/skills/plan/references/complexity-profiling-workflow.md` — where F is scored
- `.claude/rules/phase-completion-gate.md` — the `cook-state update` contract this extends
- `.claude/rules/model-escalation.md` — the same three-layer shape, applied to model drift
