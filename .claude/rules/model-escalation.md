# Model Assignment

Which model each agent runs on, and why. Every agent's model lives in **one place** — the `model:`
field of its own `.claude/agents/<name>.md` frontmatter. There is no model config in `.ck.json`
(the `model` key there belongs to gemini) and no per-skill model setting.

## A skill's model: declarable, not observed to apply

`/cook`, `/fix`, `/debug`, `/browser`, `/plan`, `/brainstorm` are **skills**: instructions injected
into the running context. `.claude/schemas/skill-schema.json` declares `model`, `effort`, `context`
and `agent` as skill frontmatter fields and the harness parses them, but a skill's `model` does not
change the model its reply runs on (tested in the VSCode extension and the CLI). Do not build on it.

Untested: `model` combined with `context` or `agent`. To test, create a skill with `model: sonnet`
whose body asks for one fixed token, invoke it, and read the reply's `model` field in
`<claude-projects>/<project>/<session-id>.jsonl` — never ask the model what it is.

Consequence: a skill's own routing and gate decisions run on the session model, even though the
agents it spawns are pinned. If a skill's reasoning matters, pick the session model before
invoking it.

## The tiers

| Tier | Model | Agents |
|---|---|---|
| **Interactive** — the user picks the model and reads the result in that session | `inherit` | `brainstormer`, `planner` |
| **Automated** — spawned by a skill, not chosen per-run by anyone | `opus` | `code-reviewer`, `code-simplifier`, `debugger`, `designer`, `phase-complexity-profiler`, `researcher`, `security-auditor`, `tester` |
| **Implementation** — executes a spec someone else already settled | `opus` | `developer` |
| **Mechanical** — fixed procedure, no judgement | `haiku` | `api-contract-enforcer`, `docs-manager`, `git-manager`, `journal-writer`, `project-manager`, `reuse-scout` |

### `developer` and its per-caller overrides

`developer`'s frontmatter default is `opus`, matching the resolver fail-safe. Every caller that
wants a different tier passes it at the spawn, and that includes callers that want the *cheap*
tier:

| Caller | Model | Why |
|---|---|---|
| `/cook` | per-phase grade | Resolved by `lib/phase-model-resolver.cjs` from the phase file's `model:` field — see "The phase roster" below. Every grade is passed as the `model` argument. Missing, invalid, unprofiled or stale → `opus` |
| `/fix` | `opus` | Fixing is diagnosis-adjacent — the spec is what you are still working out, so there is no settled plan to execute |
| `/browser`, direct spawn | pass `model: "sonnet"` explicitly | Executing a settled spec is still sonnet work — an omitted argument buys `opus` |

**The agent registry is read once, at session start.** Editing `.claude/agents/*.md` — or adding
a file — has no effect until a new session. Verified: a mid-session frontmatter change kept
running the value the session booted with, and a newly created agent was not found at all.

Two agents sit outside the tiers on `sonnet`: `migration-orchestrator` and
`type-safety-guardian`. Neither is spawned by the workflow skills above — they are invoked directly
for one-off jobs, so they were left where they were rather than swept into a tier they do not
participate in.

### The phase roster

A **plan phase** draws from a four-model roster — `haiku | sonnet | opus | fable`, exactly the
Agent tool's `model` enum, so every grade is passed at spawn as-is.
The model comes from a seven-dimension cost score, not from what the file paths are called —
full rubric in `.claude/skills/plan/references/complexity-profiling-workflow.md`:

| Score | Model | Meaning |
|---|---|---|
| ≥ 13 **and** concurrency ≥ 2 | `fable` | extremely hard: near-maximal cost of error **and** needle-hunting (races, locks, leaks) |
| 10 – 12 | `opus`, effort `high` | irreversible, wide, or poorly covered by tests |
| 7 – 9 | `opus`, effort `medium` | multi-file reasoning, real concurrency, blast radius or open decisions |
| 2 – 6 | `sonnet` | ordinary implementation work (F=2, no Test Spec, is the norm) — Sonnet 5.5 is within ~2 points of Opus 5.5 on most evals at half the price |
| ≤ 1 | `haiku`, effort `low` | trivial, additive, tightly specified; never a risk-trigger file |

The risk *gates* — irreversible work, security-critical — raise a phase to `opus/high` whatever
it scored. A haiku pick touching any risk-trigger file (payments, migration, public API, CI…) is
raised to `sonnet`, and a phase with no tests at all never lands below `opus`. A phase marked
`visual-review: true` (the audit and final sweep of visual-fidelity work) never lands below `opus`
either — reading reference images is where Opus 5.5 is clearly ahead.

At plan time the ballot offers the scored model first, labelled recommended, with the next notch
cheaper and dearer as alternatives. Phases in the haiku and sonnet bands are not asked about.

A high score alone does **not** buy fable — it is a side branch chosen by the character of the
work, and `concurrency ≥ 2` is what selects it. Security phases are barred from fable outright:
fable hands cyber-adjacent work to an older model behind its safeguard, so it is the weakest
choice for exactly that job.

The fable bar sits at 13 of a possible 18: Opus 5.5 matches or beats Fable 5.1 on aggregate
intelligence at well under half the price, so fable is for the extreme end only, and the
`C ≥ 2` gate still applies on top of the score. `reasoningEffort` is recorded but never passed
at spawn (see below), so `opus/high` and `opus/medium` are the same spawn.

A phase that scored too low is caught at run time: a stuck `haiku`/`sonnet` developer is
re-spawned on `opus` (`cook/references/subagent-patterns.md` → "When a developer is stuck").

`economy` mode reads the same rubric one notch cheaper (haiku up to 2, sonnet up to 8, fable bar at 15),
selected with `/plan --pick-models=economy`.

Thresholds live in `MODES` in `.claude/hooks/lib/phase-rubric.cjs`, the dimension detectors in
`phase-rubric-signals.cjs`, the accepted values in `phase-model-resolver.cjs`
(`VALID_MODELS`). None of them belongs in `.ck.json`. A phase's model may come from the score
or from a user pick at plan time; both are recorded in `modelReason`, so `user-pick`
distinguishes them.

`reasoningEffort` is written into the phase file but **not applied at spawn** — the Agent tool
accepts `model` and not `effort`. It is intent and audit trail until the harness supports it.

The resolver's fail-safe is `opus`, which sits *below* `high`. Deliberate — it fires on
never-profiled, hand-edited and `--fast` phases, and routing all of those to the top tier
costs more than the risk it removes.

`inherit` is for the two entry points the user deliberately steers: `/brainstorm` and `/plan`. There,
picking a lighter model is a real choice with immediate feedback — a weak result is visible in that
same turn and costs one retry.

Everything else is pinned. Automated work should not silently change tier because a session was
opened on a different model, and pinning keeps runs comparable across sessions.

The automated tier sits at `opus` as a **provisional** choice favouring quality while the workflow
settles. It is not a permanent commitment — see "Dialling cost back" below.

## Overriding per spawn

The Agent tool accepts a `model` parameter that beats the frontmatter:

```
Agent(subagent_type: "debugger", model: "sonnet", description: "...", prompt: "...")
```

Verified: a `reuse-scout` pinned to `haiku` in frontmatter ran as `claude-sonnet-5` when spawned
with `model: "sonnet"`.

**It only accepts the four aliases** `sonnet | opus | haiku | fable`. A specific version —
`claude-opus-4-8` — is an `InputValidationError`, which is why neither the phase roster nor any
agent frontmatter pins one.

**Do not create model-named agents** (`opus.md`, `fable.md`) to switch models. An agent is defined
by its role — its prompt and tools — not by a model. A model-named agent has no expertise to encode,
so you trade the specialist prompt for the tier instead of getting both, and you need one variant
per role × model.

When you do pass an override, it is a decision made on the user's behalf, so
`surface-silent-decisions.md` applies. Disclose it twice:

1. **In the spawn `description`** — `"Debug auth race — running on sonnet"`. `description` is a
   tool-call parameter, so it renders as the agent's label; it is immune to the mid-turn text
   problem described in `decision-prompt-visibility.md`.
2. **In the end-of-turn decisions block** — with the reason, which `description` is too short to hold.

Never announce an override only as text emitted before the Agent call. On the VSCode extension that
text reaches the transcript but is never rendered.

## Never change the model of a measurement mid-loop

`code-reviewer` fills three roles — scoring review, adversarial validation, domain-risk review — and
all three feed a loop that compares one cycle against the last. Swapping its model mid-loop swaps
the instrument mid-measurement: a score moving 7 → 6 no longer distinguishes "the code got worse"
from "the reviewer got stricter", and criticals that were always present surface right after a fix,
reading as regressions the fix caused.

So reviewers are pinned from cycle 1 and never switched partway. Note also that the review score is
advisory by design (`cook/references/review-cycle.md`): a stronger model raises how many real
criticals get **found**; it does not make the number itself more trustworthy. Gate on evidenced
criticals and the artifact validator, never on the score.

## Dialling cost back

`developer` is the highest-volume agent, spawned once per phase and multiplied again under
`--parallel`, so its cost is mostly decided by the phase roster rather than by its frontmatter
default: a plan whose phases grade `sonnet` runs cheap whatever `developer.md` says. To reduce
spend further, continue with the next most spec-driven agents — `tester`, then `researcher`
(2-3 spawn in parallel on `/plan --deep`) — and prefer `--pick-models=economy` at plan time,
which moves whole bands down at once.

Keep `opus` for these regardless:

| Keep on opus | Why |
|---|---|
| `debugger` | Diagnosis is read-heavy reasoning; a wrong root cause burns the whole fix loop and still escalates |
| `code-reviewer`, `security-auditor` | Last gate before merge; a missed bug surfaces in production |
| Phases touching auth, secrets, payments, DB schema/migration, public API, CI/deploy config, or destructive filesystem ops | Risk Triggers table in `cook/references/review-cycle.md` |
| Phases whose reuse verdict is `EXTRACT-SHARED` | `reuse-first.md` — refactoring existing callers, blast radius beyond the new code |
| Re-implementation after a failed compile gate or reviewer criticals | The cheaper pass already missed it once |

## Verifying which model actually ran

The `SubagentStart` hook payload does **not** carry a `model` field — verified empirically: an
override and a default produced byte-identical payloads apart from `agent_id`. `agent_type` is the
only model-adjacent signal a hook can read.

Because nothing checks the choice at spawn time, check it afterwards:

```bash
node .claude/hooks/model-audit.cjs <plan-dir>
```

It reads the records below, prints declared-vs-actual per phase, and exits non-zero on a
mismatch. It depends on the spawn `description` starting with the phase file basename — that
prefix is the only link from a spawn back to a phase. Measured on a real 14-phase run before
this existed: all 40 spawns carried a hardcoded `opus`, one of them for a phase declaring
`sonnet`, and nothing surfaced it.

The resolved model is recorded per-subagent instead:

```
<claude-projects>/<project>/<session-id>/subagents/agent-<id>.jsonl       ← model that ran
<claude-projects>/<project>/<session-id>/subagents/agent-<id>.meta.json   ← override, if one was passed
```

`meta.json` carries `"model": "<override>"` only when one was passed explicitly; the `.jsonl` records
the fully resolved id (`claude-opus-5`, `claude-haiku-4-5-20251001`, …) either way. Join on the
`agent_id` the hook does receive. This is a post-hoc audit trail, not a live signal.

## Related

- `surface-silent-decisions.md` — the disclosure contract for overrides
- `decision-prompt-visibility.md` — why mid-turn text is not a disclosure channel
- `cook/references/review-cycle.md` — Risk Triggers and the advisory-score rule
