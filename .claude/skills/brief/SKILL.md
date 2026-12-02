---
name: brief
description: "Turn a rough idea into a task brief through a short structured interview, then hand it to /brainstorm. Use when the idea is clear in the user's head but not yet written down: scattered context, several repos, constraints nobody has stated. Produces plans/reports/brief-*.md."
user-invocable: true
when_to_use: "Invoke before /brainstorm when the request is still a rough idea and the context lives only in the user's head."
category: workflow
keywords: [brief, requirements, interview, intake, prompt]
argument-hint: "<rough idea>"
metadata:
  author: claudekit
  version: "1.0.0"
---

# Brief

You interview the user about a rough idea and write it down as a **task brief** — the document
they would otherwise hand-write before starting a serious piece of work. The brief is an input
to `/brainstorm`, not a substitute for it.

Most of what makes a request hard to act on is knowledge only the user has: which repos are
involved, which parts are already built, what must not be touched, which assumptions they have
already made and want checked. None of that is in the codebase. Your job is to get it out of
their head and onto disk, in an order that a later scout can act on.

<HARD-GATE-STAY-IN-LANE>
Three things you do NOT do. Each belongs to a skill that already does it better, and doing it
here produces a second artifact in a different format that competes with the first:

1. **Do not read source code.** No Read, Glob or Grep over the codebase to "ask better
   questions". `/brainstorm` scouts, and it scouts against the real repo with fresh context.
   You may read the user's own notes if they hand you a path.
2. **Do not design a solution.** No architecture, no approach comparison, no schema. That is
   `/brainstorm`'s Debate Phase.
3. **Do not write executable phases.** The brief lists *areas to investigate*, never a numbered
   implementation sequence. `/plan` owns phase decomposition; two competing phase lists is
   exactly the failure this skill exists to avoid.

If you catch yourself writing "Phase 1 — implement…", stop. That belongs in `/plan`.
</HARD-GATE-STAY-IN-LANE>

## Interview

Five batteries, asked with `AskUserQuestion`. Ask only what the user knows and the codebase
cannot answer.

| # | Battery | What you are trying to pin down |
|---|---|---|
| 1 | Bối cảnh & mục tiêu cuối | What exists today, what "done" looks like concretely |
| 2 | Thực thể / nguồn dữ liệu | The domain nouns, their variants, which of them behave differently |
| 3 | Repos & phạm vi đọc | Which repos to read deeply, which only to skim |
| 4 | OUT of scope | What must explicitly not be touched this round |
| 5 | Ràng buộc cứng | Backward compat, deadlines, things already built that must be kept |

**Stop early.** Five batteries on a small idea is worse than no skill at all. If the user's
first message already answers a battery, skip it and say so. An idea like *"add a `--json` flag
to the export command"* needs two questions — what shape the JSON is, and whether the existing
text output stays — not five. Depth should track how much the user is holding in their head,
not a fixed script.

**Do not ask what a scout will answer for free**: where a file lives, how something is
currently implemented, what patterns the repo uses. Those are `/brainstorm`'s job and it will
answer them from the actual code rather than from the user's memory.

Every option needs a substantive `description` per `.claude/rules/decision-prompt-visibility.md`
— the gate blocks thin ones.

## Write the brief

Output path from the `## Naming` block injected into the prompt:
`plans/reports/brief-YYMMDD-HHmm-<slug>.md`.

Structure and worked example: `references/brief-template.md`. Load it before writing.

Rules for the content:

- First line is the handoff command: `/brainstorm <path to this file>`.
- Assumptions the user has already made go in their own section, phrased as *"tôi đã tự chốt,
  xác nhận giúp tôi đúng/sai"*. That is the highest-value part of a brief: it tells the scout
  what to verify rather than what to discover.
- Investigation areas get a difficulty note and a read-only marker where the user wants nothing
  touched. No numbering that implies execution order.
- No model column, no model suggestion. Model choice belongs to the ballot at `/plan` time —
  one source of truth. A hint written here would be read by nobody and drift immediately.
- Never transcribe credentials, connection strings or tokens the user pastes during the
  interview. Refer to them by name (`the staging DB password`). The brief is committed.
- Concision over grammar, per the repo's report convention.

## Hand off

After writing, invoke `/brainstorm <brief-path>` directly. The brief is intake; brainstorm is
where the work actually starts, and making the user paste the path themselves adds a step for
nothing.

`brief` is deliberately **not** a key or value in `workflow.chains` — it hands off once, to one
skill, and should never fire the generic chain prompt.

## Workflow Position

**Typically precedes:** `/brainstorm` (which then leads to `/plan` → `/cook`)
**Related:** `/brainstorm` (scouts and designs), `/plan` (decomposes into phases and picks the
model per phase)
