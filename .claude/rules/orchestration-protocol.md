# Orchestration Protocol

## Delegation Context

When spawning subagents via Task tool, include in the prompt:

1. **Work Context Path**: The git root of the PRIMARY files being worked on
2. **Reports Path**: `{work_context}/plans/reports/` for that project
3. **Plans Path**: `{work_context}/plans/` for that project

**Example:**
```
Task prompt: "Fix parser bug.
Work context: /path/to/project-b
Reports: /path/to/project-b/plans/reports/
Plans: /path/to/project-b/plans/"
```

**Rule:** If CWD differs from work context (editing files in different project), use the **work context paths**, not CWD paths.

---

#### Sequential Chaining
Chain subagents when tasks have dependencies or require outputs from previous steps:
- **Planning → Implementation → Testing → Simplification**: Use for feature development (order per `workflow.chains`; review runs inside `cook`/`fix`)
- **Research → Design → Code → Documentation**: Use for new system components
- Each agent completes fully before the next begins
- Pass context and outputs between agents in the chain

#### Parallel Execution
Spawn multiple subagents simultaneously for independent tasks:
- **Code + Tests + Docs**: When implementing separate, non-conflicting components
- **Multiple Feature Branches**: Different agents working on isolated features
- **Cross-platform Development**: iOS and Android specific implementations
- **Careful Coordination**: Ensure no file conflicts or shared resource contention
- **Merge Strategy**: Plan integration points before parallel execution begins

---

## Subagent Status Protocol

Subagents MUST report one of these statuses when completing work:

| Status | Meaning | Controller Action |
|--------|---------|-------------------|
| **DONE** | Task completed successfully | Proceed to next step (review, next task) |
| **DONE_WITH_CONCERNS** | Completed but flagged doubts | Read concerns → address if correctness/scope issue → proceed if observational |
| **BLOCKED** | Cannot complete task | Assess blocker → provide context / break task / escalate to user |
| **NEEDS_CONTEXT** | Missing information to proceed | Get the answer → **resume the same agent** (below), do not re-dispatch |

### Handling Rules

- **Never** ignore BLOCKED or NEEDS_CONTEXT — something must change before retry
- **Never** force same approach after BLOCKED — try: more context → simpler task → more capable model → escalate
- **DONE_WITH_CONCERNS** about file growth or tech debt → note for future, proceed now
- **DONE_WITH_CONCERNS** about correctness → address before review
- If subagent fails 3+ times on same task → escalate to user, don't retry blindly
- Stuck `BLOCKED` (developer, 5 verify runs without progress) in cook → fixed ladder in `.claude/skills/cook/references/subagent-patterns.md` ("When a developer is stuck")

### Answering a NEEDS_CONTEXT without throwing the work away

A subagent cannot ask the user anything — it has no `AskUserQuestion`, and nothing it prints
reaches a screen. So a question it cannot answer from the repository has to travel: subagent →
controller → user → back.

The return leg is the part that is easy to get wrong. Spawning a fresh agent with the answer
appended re-reads every file the first one read and re-derives everything it had already worked
out, at full price. Resume the existing one instead:

```
Agent(...)                     → returns Status: NEEDS_CONTEXT + the question, and an agentId
AskUserQuestion(...)           → put the subagent's question and options to the user verbatim
SendMessage(to: <agentId>, …)  → the same agent continues, transcript intact
```

Measured end to end: the resumed agent answered from what it had already read and made exactly
one tool call — the `Write` it had been stopped before reaching. It re-read nothing.

Rules for the controller:

- **Do not answer on the subagent's behalf.** It stopped because the answer was not in the code.
  Deciding for it converts a question into a silent default (`surface-silent-decisions.md`).
- **Pass the question through, keeping its options and trade-offs.** The subagent read the code;
  its framing is better than a paraphrase, and `decision-prompt-visibility.md` requires each
  option to carry a real description anyway.
- **Send the reason with the answer**, not just the verdict. The subagent usually has to write
  the decision down, and a bare pick gives it nothing to record.
- **Re-dispatch only when resuming genuinely fails** — a dead agent id, or a task whose scope the
  answer changed so much that the old context is now misleading.

Applies to any long-running subagent, not only `cook`.

### Reporting Format

Subagents should end their response with:

```
**Status:** DONE | DONE_WITH_CONCERNS | BLOCKED | NEEDS_CONTEXT
**Summary:** [1-2 sentence summary]
**Concerns/Blockers:** [if applicable]
```

---

## Context Isolation Principle

**Subagents receive only the context they need.** Never pass full session history.

### Rules

1. **Craft prompts explicitly** — Provide task description, relevant file paths, acceptance criteria. Not "here's what we discussed."
2. **No session history** — Subagent gets fresh context. Summarize relevant decisions, don't replay conversation.
3. **Scope file references** — List specific files to read/modify. Not "look at the codebase."
4. **Include plan context** — If working from a plan, provide the specific phase text, not the entire plan.
5. **Preserve controller context** — Coordination work stays in main agent. Don't dump coordination details into subagent prompts.

### Prompt Template

```
Task: [specific task description]
Files to modify: [list]
Files to read for context: [list]
Acceptance criteria: [list]
Constraints: [any relevant constraints]
Plan reference: [phase file path if applicable]

Work context: [project path]
Reports: [reports path]
```

### Anti-Patterns

| Bad | Good |
|-----|------|
| "Continue from where we left off" | "Implement X feature per spec in phase-02.md" |
| "Fix the issues we discussed" | "Fix null check in auth.ts:45, root cause: missing validation" |
| "Look at the codebase and figure out" | "Read src/api/routes.ts and add POST /users endpoint" |
| Passing 50+ lines of conversation | 5-line task summary with file paths |

---

## Agent Teams (Optional)

For multi-session parallel collaboration, coordinate agents manually via the orchestration patterns above.
