# Decision-Prompt Visibility

`AskUserQuestion` renders a popup with **short labels + one-line descriptions only**. It is a tool for capturing a **decision**, NOT for explaining the thing being decided. The full content lives in your thinking — which the user never sees.

## The bug this prevents

A skill computes "Phương án A / Phương án B" (or "Approach 1 vs 2", named designs, a recommended option) entirely inside `thinking`, then fires `AskUserQuestion` asking *"Bạn duyệt Phương án A chứ?"*. The popup label says `Phương án A (canonical DTO + 6 phases)` — but the user has **never seen what Phương án A actually contains**. They are asked to approve a black box.

## The rule

When `AskUserQuestion` options **reference a named alternative, a design, a recommendation, or any artifact the user has not already seen printed**, the content being decided MUST be visible to the user.

**There is exactly one way to satisfy this: `description`.** Give every named-alternative option a
substantive `description` (≥ 40 chars) stating what the option IS plus its main trade-off. The
popup must stand on its own — a reader who scrolled past everything above it can still choose
correctly.

`preview` (multi-line markdown) is an optional extra where a harness renders it. It is **not** a
substitute: the VSCode extension popup does not render `preview` at all, so an option whose
explanation lives only there shows the user a bare label.

**Prior response text does not count either.** In some harnesses (e.g. VSCode extension), assistant
text emitted *mid-turn* (before/between tool calls) reaches the transcript but is **never rendered
to the user**. A gate that accepted it was verifying text nobody could read. Only content inside the
tool call is guaranteed to reach the screen.

Printing the options as end-of-turn text before the ballot is still **good practice** for genuinely
complex designs — it gives room for detail no `description` can hold. It is a supplement, never the
mechanism.

### Explain = end turn (recommended)

When the user asks for an explanation / analysis / deep-dive — including by picking an
"explain more" / "Hỏi thêm" option **inside a popup** — prefer delivering the answer as the
**final text of the turn, with no tool call after it**, and open the ballot in the next turn.
A popup answer is a `tool_result`, not a turn boundary, so text printed between two popups in one
turn is swallowed on affected harnesses.

Because `description` is enforced, the popup is self-sufficient; use the extra turn only when the explanation genuinely exceeds what descriptions can carry, not as routine ceremony.

**Never replace a ballot with prose.** Asking the user to "trả lời bằng text giúp tôi" or handing
them a numbered-question list to type answers to is a violation, not compliance — it breaks decision
capture and workflow chaining. The `AskUserQuestion` ballot still fires.

## What does NOT need this

- Pure clarifying questions grounded in facts already on screen ("Endpoint in `src/api/users.ts` or new `src/api/profile/`?") — the options are self-explanatory.
- Workflow-chain prompts ("Proceed to /test / Stop here") — the next-step names are self-describing.
- Yes/no confirmations of something stated verbatim in the prior visible turn.

The trigger is specifically: **the option text references content the user has only seen in label form, or not at all.**

> Complement: when you **don't** ask but still decide something on the user's behalf (default pick, assumption, scope cut), surface it per `.claude/rules/surface-silent-decisions.md`. Asked or not, every decision made for the user must be visible.

## Anti-patterns (forbidden)

| Pattern | Why it's wrong |
|---|---|
| Designing options A/B/C in `thinking`, then only surfacing them as popup labels | User approves a black box; cannot make an informed choice |
| `question: "Duyệt thiết kế Phương án A chứ?"` with no prior visible description of A | "Phương án A" is undefined from the user's side of the screen |
| Bare 5-word labels with empty/skimpy descriptions | Labels are identifiers, not specs — the user cannot infer the design |
| Putting the explanation in `preview` and leaving `description` short | The VSCode popup does not render `preview` — the user sees a bare label |
| Relying on text printed earlier in the same turn to explain the options | Mid-turn text is swallowed on some harnesses; the user never saw it |
| Padding `description` with filler just to clear the 40-char gate | Gate is a guard-rail, not the goal — content must actually explain the option |

## Enforcement

The `decision-visibility-gate` hook (`PreToolUse`, matcher `AskUserQuestion`) blocks calls that
violate this rule. When blocked, the hook exits 2 and prints a corrective stderr message listing
the missing option labels and the self-correction steps.

### Modes

| Mode | Behaviour | Config |
|---|---|---|
| `strict` (default) | Every named-alternative option must have a `description` ≥ 40 chars. Nothing else passes — not `preview`, not prior visible text. | _(no config needed)_ |
| `minimal` | Passes when ≥ 100 characters of visible text exist in the lookback window **or** every named-alternative option has a `description` ≥ 40 chars. | `hooks['decision-visibility-gate']: { "mode": "minimal" }` |

`minimal` keeps the visible-text path on purpose: it is the explicit opt-out for projects on
harnesses that do render mid-turn text. `strict` does not accept it, because the harnesses that
swallow that text give no signal that they did.

**Named-alternative signals:** label matches the `Phương án/Approach/Plan/Design + X` prefix
pattern, or contains an em-dash (—). A bare `(Recommended)` suffix is NOT a signal — the
AskUserQuestion convention appends it to the suggested option of any question, including plain
clarifying prompts, so gating on it blocks ordinary questions.

### Disable / configure (`.claude/.ck.json` or `.codex/.ck.json`)

```jsonc
// Disable entirely (skip the gate for this project):
{ "hooks": { "decision-visibility-gate": false } }

// Soften to minimal mode:
{ "hooks": { "decision-visibility-gate": { "mode": "minimal" } } }
```

### Exempt patterns (built into the checker)

The gate does **not** fire for:
- Questions whose `header` is in the fixed exempt set: `Next step`, `File Access`,
  `Plan Dependency`, `Planning Operation`
- Questions where every option label matches workflow-chain patterns
  (`Proceed to /`, `Skip to /`, `Stop here`, `Cook now`, …)
- Short binary confirms: exactly 2 options, both ≤ 25 chars, no em-dash

### Exempt-list coupling warning

The exempt header set lives in `.claude/hooks/lib/decision-visibility-checker.cjs`
(`EXEMPT_HEADERS`). If chain-prompt `header` strings change in `workflow-chaining.md` (e.g.
`"Next step"` is renamed), the `EXEMPT_HEADERS` constant in the checker **must** be updated in
the same commit — and the `.codex/hooks/lib/` mirror kept byte-identical.

**Codex:** `.codex/hooks/lib/` mirrors this lib for parity; the codex runtime does not support
`AskUserQuestion` PreToolUse gating so the gate is claude-side only. Lib mirror kept in sync to
share classification logic if codex ever gains this hook event.

## Scope

Applies to every skill and to direct (non-skill) turns. Most acute in `brainstorm` (design-approval gate) and `plan` (handoff / scope selection), but the rule is universal: **never ask the user to choose between things they cannot see.**
