# Explain Workflow

`/plan explain [plan-path]` — read a finished plan back in plain language: how long each phase
is estimated to take, which model it will run on, how hard that model is told to think, and
what the phase actually does.

Read-only. This subcommand never writes to `plan.md`, a `phase-*.md`, or the profile sidecar.
If reading a plan makes you want to change something, that is `/plan validate`,
`/plan red-team`, or `set-model` — not this.

## Plan Resolution

1. `$ARGUMENTS` is a path → use it. Accept either the plan dir or the `plan.md` inside it, and
   resolve to the dir.
2. Else read the `## Plan Context` block injected by the hook → use the active plan.
3. Neither → ask the user for a path. Do not guess from `plans/` listing order.

## Workflow

### Step 1: Digest

```bash
node .claude/hooks/plan-profile.cjs digest <plan-dir>
```

This joins each phase's frontmatter (`title`, `status`, `priority`, `effort`,
`model`, `reasoningEffort`, `score`, `modelReason`, `dependencies`) with the profile sidecar
(`breakdown` A–G, `gates`, staleness hash) and the phase's own `## Verification` block. Read
its output — the numbers in your explanation come from here, never from memory.

Two markers matter and MUST be carried into the explanation:

| Digest marker | What to tell the user |
|---|---|
| `← chưa profile, đây là fail-safe của cook` | Nobody graded this phase. `opus/high` is cook's fallback, not a decision. |
| `⚠ nội dung phase đã sửa sau lần chấm điểm` | The phase body changed after scoring — the score describes an older version. |
| `kiểm THIẾU — F=n` | Phase can fail silently and declares no check (`.claude/rules/phase-verification-gate.md`). |

`no-phase-files` → the directory holds no phases. Say so and stop.

### Step 2: Read the phases

Read `plan.md` and every `phase-*.md`. The digest gives you the `## Overview` line; the
narrative needs `## Implementation Steps`, `## Success Criteria` and `## Risk Assessment` too.
Reading the whole plan is also what catches contradictions the digest cannot see.

### Step 3: Compose the explanation

One block per phase, in phase order, plus a short whole-plan header. Rules:

- **No code.** No snippets, no signatures, no config blocks. If a phase can only be explained
  by showing code, explain the intent instead and name the file.
- **Plain language.** The reader is deciding whether to cook this plan, not reviewing a diff.
  Prefer "xoá cột khỏi DB, không lùi lại được" over "A=3 irreversible".
- **Translate the numbers, do not just repeat them.** `effort: "4h"` is a time estimate;
  `reasoningEffort` is how hard the model is told to think and is currently recorded but not
  passed at spawn — say that when it comes up. `score` is the seven-dimension cost score from
  `references/complexity-profiling-workflow.md`; name the one or two dimensions that actually
  drove the model choice, not all seven.
- **Say why the model, in one sentence.** "opus vì phase này sửa 2 repo và chưa có test" is
  the useful form. `modelReason: "user-pick"` means the user chose it at the ballot — say so.
- **Flag, do not fix.** Blocked phases (`blocked:unverified-assumption`), missing verification,
  stale scores, empty `dependencies` on a phase that obviously depends on another — report
  them in one line each. Repairing them is a different command.

Suggested per-phase shape (adapt to the plan; do not pad):

```
### Phase 02 — Set-model command  ·  3h  ·  opus/medium  ·  score 5
Làm gì: <2-4 câu, không code>
Vì sao model này: <1 câu>
Kiểm tra bằng: <verify command, hoặc "chưa khai báo">
Cần chú ý: <chỉ ghi khi có cảnh báo>
```

Close with a 2-3 line summary: total phases, the effort estimates added up where the units
allow it, the model tally, and any phase the user should look at before cooking.

### Step 4: Hand off

Print the explanation as the **final text of the turn**, then open a short
`AskUserQuestion` per `.claude/rules/decision-prompt-visibility.md`. Offer at most:

- `/cook <plan-dir>` — start implementing
- `set-model` for a named phase — the user disagreed with a model after reading it
- `/plan validate` — the explanation surfaced open assumptions
- Stop here

Omit any option the plan does not warrant. Every option needs a real `description` (≥ 40
chars) stating what it does and its trade-off.

## Anti-patterns

| Pattern | Why it is wrong |
|---|---|
| Explaining from memory of the plan instead of running `digest` | Model and score drift after every gate; hand-copied numbers go stale silently |
| Pasting the raw digest output as the answer | The digest is grounding, not the deliverable — the point is the plain-language part |
| Including code snippets "for clarity" | Explicitly out of scope; the phase file already holds the detail |
| Editing a phase because the explanation exposed a problem | This subcommand is read-only — report it and let the user pick the repair path |
| Repeating all seven rubric dimensions per phase | Noise; name only the ones that moved the model |

## Related

- `references/complexity-profiling-workflow.md` — the rubric behind `score`, `model`, `reasoningEffort`
- `.claude/rules/phase-verification-gate.md` — what a missing `## Verification` means
- `.claude/rules/model-escalation.md` — the model roster and why a phase lands where it does
