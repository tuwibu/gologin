# Phase Scoring Workflow

Step 7b of `/plan`. Scores every phase so `/cook` can run each phase's `developer` on the
right model without the session model deciding for it.

## The idea in one paragraph

A phase is expensive when it is **hard to undo**, **hard to verify**, or **wide**. It is cheap
when someone already pinned the behaviour. So the score is seven dimensions — six that add
cost, one that subtracts it — and the total picks a rung on a ladder that climbs by reasoning
effort rather than by swapping models. Fable is not the top rung; it is a side branch taken
only by phases that are both very expensive to get wrong and needle-hunting in character.

## The seven dimensions

Each scores 0-3, except G which scores −3 to 0.

| | Dimension | Scored by | High score means |
|---|---|---|---|
| **A** | Cannot be rolled back with code | code | `DROP COLUMN`, deletes files, production migration or backfill |
| **B** | Decisions still open in the phase | agent | an unverified assumption that shapes — or blocks — the design |
| **C** | Concurrency and state | agent *(code floor)* | a real race, lock, unique-index collision, leak; not merely stateful |
| **D** | Blast radius | code | ≥2 repos, or a contract that leaves the process |
| **E** | How much the plan can be trusted | agent | Critical red-team findings pointing at this phase |
| **F** | How quietly it can be wrong | code | `test-strategy: none`, or no `## Test Spec` at all |
| **G** | Tight constraints *(subtracts)* | agent | a locked spec plus "must NOT change the return value" |

A, D and F read the phase file's **structure** — paths, `Delete:` lines, frontmatter — so they
live in `.claude/hooks/lib/phase-rubric-signals.cjs`. B, C, E and G need prose read, so they
come from the `phase-complexity-profiler` agent with evidence attached.

**C is scored by the agent over a structural floor.** It began as keyword matching and was
wrong on half the phases of a real plan: it scored 3 on the line *"đây **không phải** race"*
and 2 on the config key `cooldown_minutes`. No regex separates a word that names the work from
one that denies it or one that is merely an identifier. What remains in code is a floor the
agent cannot go below — a phase editing a worker, queue, scheduler, dispatcher or lock module
floors at 2, because that is structure rather than vocabulary.

D still reads a few keywords for the external-contract signal, so a **documentation-only**
phase — every path a `.md` or under `docs/` — scores C = 0 and D capped at 1: a doc has to
*describe* races and cross-repo contracts, and describing one is not doing one. One code file
in the list and both signals apply again. B, E and G need prose read and reports
cross-referenced — the two dimensions most easily scored on vibes — so they come from the
`phase-complexity-profiler` agent with evidence attached. **No agent pass means B, E and G
score 0**, which under-states cost rather than inventing a number.

## Thresholds and the two modes

| Total | `balanced` (default) | `economy` |
|---|---|---|
| ≤ 1 | haiku, effort `low` | haiku |
| 2 | sonnet | haiku |
| 3 – 6 | sonnet | sonnet |
| 7 – 9 | opus, effort `medium` | sonnet (to 8), then opus `medium` |
| 10 – 12 | opus, effort `high` | opus, `medium` (to 11), then `high` |
| ≥ 13 **and C ≥ 2** | **fable** | opus, `high` (fable bar is 15) |
| ≥ 15 **and C ≥ 2** | **fable** | **fable** |

`economy` is the same rubric read one notch cheaper. It does not change what a phase *is* —
only how much is spent before the evidence justifies it. Pick it when the plan is long and
the budget matters more than the last increment of care.

Haiku records `low`; every other band uses only `medium` and `high`. There is no `max`: raising effort past `high` trades
coverage for precision, and most phase work is a sweep — finding the callsite nobody listed —
where coverage is the thing that matters.

### Why sonnet owns the middle and fable only the extreme

Sonnet 5.5 sits within about two points of Opus 5.5 on most coding and agentic evals
(CursorBench, OSWorld, GDPval-AA; ahead on Terminal-Bench) at half the price. Opus pulls clearly
ahead only on wide, multi-file repository work (SWE-Bench Pro), so it starts at 7 — the scores
that carry real blast radius, open decisions or weak tests.

Opus 5.5 matches or beats Fable 5.1 on aggregate intelligence at well under half the price, so
fable is reserved for near-maximal scores (13 of 18) that also pass the `C ≥ 2` gate.

`reasoningEffort` is written into the phase file, but the Agent tool takes no effort parameter,
so `opus/high` and `opus/medium` produce the same spawn; the split is a record of intent.

A phase that turns out harder than it scored is caught at run time instead: a stuck sonnet
developer is re-spawned on opus (`cook/references/subagent-patterns.md` → "When a developer is
stuck").

## When Fable is chosen

Two conditions, both required:

1. score at or above the mode's bar (8 balanced, 12 economy), **and**
2. **C ≥ 2** — the phase is about concurrency, state, or a leak

That is the shape of work where a needle exists and Opus may walk past it: race conditions,
lock ordering, memory leaks, idempotency that fails only under overlap. A `DROP COLUMN` is
dangerous but not subtle, so it does not qualify — it gets opus/high plus a human gate.

**Security work is barred from Fable outright.** Fable is Mythos behind a safeguard that hands
cyber-adjacent queries to an older model, so paying Fable rates for an auth or secrets phase
buys a downgrade. Those go to opus/high, and the reason is recorded as
`fable-gate:declined-security-sensitive`.

## Floor rules

These only ever raise, and each names itself in `gates`:

| Trigger | Effect |
|---|---|
| `A = 3` — a one-way step | at least `high`, plus `irreversible:human-review` |
| security-sensitive **and** `E ≥ 3` | at least `high`, and fable is refused |
| `F = 3` — no tests at all | never lands on haiku or sonnet |
| haiku pick **and** any risk-trigger file (payments, migration, public API, CI…) | at least sonnet, plus `risk-trigger:min-sonnet` |
| frontmatter `visual-review: true` — a visual audit or final sweep | at least `opus`, plus `visual-review:min-opus` (see `visual-fidelity-phase-structure.md`) |
| `B = 3` — a blocking assumption | **`blocked:unverified-assumption`** — fix the phase file, do not cook it |

`B = 3` is the important one. A bigger model asked the wrong question returns a confident
wrong answer at any price; the fix is to repair the phase, then re-score.

## How it runs

```bash
# code dimensions only
node .claude/hooks/plan-profile.cjs profile <plan-dir>

# with the agent's B/E/G, and in economy mode
echo '<agent-json>' | node .claude/hooks/plan-profile.cjs profile <plan-dir> --stdin-raises --mode economy
```

Spawn `phase-complexity-profiler` over the plan directory first; it returns
`{ "<phase-file>": { B, C, E, G, securityCritical, evidence } }`. Values outside their bands
are clamped in code, not trusted to the prompt, and a `C` below the structural floor is
ignored rather than honoured.

**Without the agent pass, C carries only its floor.** Running `plan-profile.cjs` by hand on a
plan full of races will under-score it — the safe direction is not the same as the right one,
so do not read a no-agent run as a verdict.

## What it writes

Into each phase file's frontmatter:

```yaml
complexity: high
model: opus
reasoningEffort: high
score: 9
modelReason: "score:9, irreversible:human-review"
```

`reasoningEffort` is recorded but **not yet applied at spawn** — the Agent tool takes `model`
and not `effort`. It is intent and audit trail; when the harness gains the parameter it is a
wiring change, not a re-score. Note `effort:` in phase frontmatter is a *time estimate* and is
unrelated.

The sidecar `<plan-dir>/.plan-profile.json` additionally carries `breakdown`, `evidence`,
`gates` and the `mode` the plan was scored under, plus per-phase body hashes so cook can tell
whether a phase changed after scoring.

### F ≥ 2 buys a `## Verification` block, not just a model

F is the dimension that asks how quietly a phase can be wrong. Where it reaches 2, the model
grade alone is not enough: a phase that produces analysis, documentation, or SQL that will not
run until production passes the compile gate and has no tests, so nothing downstream ever looks
at it. Such a phase MUST carry a `## Verification` section naming a command that exits non-zero
when the work is wrong — or `none possible` with a reason.

Read `breakdown.F` from the sidecar after profiling and write the block into every phase at or
above the threshold, before the model ballot. Full contract, including what makes a command
acceptable: `.claude/rules/phase-verification-gate.md`.

## What it prints

End-of-turn text, never mid-turn — on some harnesses text between tool calls is never
rendered (`.claude/rules/decision-prompt-visibility.md`):

```
Phase score (mode: balanced)
  01   2  sonnet/medium    score:2
  02   5  opus/medium      score:5
  03   9  opus/high        score:9, irreversible:human-review
  04  13  fable/high       fable-gate:needle-hunt
  → sonnet/medium×1  opus/medium×1  opus/high×1  fable/high×1
Override with: plan-profile.cjs set-model <plan-dir> <phase-file> <model>
```

Phase 03's `high` comes from a *gate*, not the score — it scored into the same band as 02 and
was raised by the irreversible-work gate.

## Reading it back later

The table above prints once, at plan time. To read a plan's grades back afterwards — with the
time estimates, the dimension breakdown and what each phase actually does, in prose — run
`/plan explain <plan-dir>` (`references/explain-workflow.md`). It is read-only and re-scores
nothing.

## The model ballot

After the table prints, ask the user which model runs each phase scoring above the sonnet
band. Phases in the haiku and sonnet bands are not asked about — they are cheap by construction.

This reverses an earlier decision that there should be deliberately no approval popup. That
held while the grade chose between two models; with a four-model roster and a real cost gap,
the person paying should get the call.

- Fires in the **main `/plan` flow only**. `/plan validate` and `/plan red-team` re-score
  silently and keep whatever model is recorded. A plan is asked once, not once per gate.
- `--no-pick-models` skips it; the table still prints.
- `--pick-models=economy` scores the plan in economy mode before asking.
- At most 4 phases per popup; each answer becomes one `set-model` call.
- Never fails the plan. A `set-model` error prints one line and planning continues.

### Ballot copy

`header`: `Phase NN model`. The scored model first, labelled "(Recommended)". Fill each
`description` from the phase's real breakdown — a description under 40 characters is blocked
by `decision-visibility-gate`:

- **the scored option** — quote the score and the dimensions driving it
  (e.g. "score 9: A=2 backfill, D=3 hai repo, F=2 chưa có Test Spec").
- **one notch cheaper** — say what is being bet (e.g. "rẻ hơn; chấp nhận nếu anh đã tự chốt
  contract và phase chỉ còn gõ theo spec").
- **one notch dearer** — only where one exists below fable: for a gate-raised `sonnet` phase
  that is `opus`. Say what buys it (e.g. "opus — đắt hơn; đáng khi phase còn quyết định kiến
  trúc chưa chốt").
- **fable** — offer it **only** when the phase scored in the `opus/high` band or above (≥ 10),
  C ≥ 2, and it is not security-sensitive; say which needle it is hunting (e.g. "race trên
  unique index, lỗi không để lại stack trace"). An `opus/medium` phase never sees fable.

Order the options so the scored one is first and carries "(Recommended)". Ordinary
implementation phases score into the sonnet band and are not asked about; a phase in the
ballot is there because something pushed it to opus — name that something.

`haiku` never appears in the ballot — it is reached only by score, and phases in its band are
not asked about.

## Overriding

```bash
node .claude/hooks/plan-profile.cjs set-model <plan-dir> <phase-file> <model>
```

It validates against the roster — `haiku`, `sonnet`, `opus`, `fable`; a hand-edited
`model: opus-4.8` is accepted by the editor and only discovered at cook time as a silent fail-safe. `set-model` records
`modelReason: "user-pick"`, and that marker protects the choice through the body edits that
`/plan validate` and `/plan red-team` make. Without it, the first gate after the ballot would
overwrite the pick.

## Calibration

This rubric was derived from reading plans, not from measured outcomes. After each phase,
record: was the score right, did a sonnet phase have to be re-run on opus, did an opus/high
phase finish in one pass. Around ten phases is enough to move a weight. Suspect **E** and **G**
first — they are the ones scored by judgement.

Thresholds live in `MODES` in `.claude/hooks/lib/phase-rubric.cjs`; dimension detectors live in
`phase-rubric-signals.cjs`. Neither belongs in `.ck.json`.

## Related

- `.claude/rules/model-escalation.md` — the agent tier roster and per-caller overrides
- `.claude/skills/plan/references/output-standards.md` — the frontmatter contract
- `.claude/skills/cook/references/workflow-steps.md` — where the model is consumed
