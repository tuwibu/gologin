# Red Team Review

Adversarially review an implementation plan by spawning parallel reviewer subagents that try to tear it apart. Each reviewer adopts a different adversarial lens. You then adjudicate findings, and the user decides which to apply.

**Mindset:** Like hiring a senior engineer who will be paged when this breaks.

## Plan Resolution

1. If `$ARGUMENTS` provided → Use that path
2. Else check `## Plan Context` section → Use active plan path
3. If no plan found → Ask user to specify path or run `/plan` first

## Workflow

### Step 1: Read Plan Files
Read the plan directory:
- `plan.md` — Overview, phases, dependencies
- `phase-*.md` — All phase files (full content)

### Step 2: Select Lenses by Plan Content

| Lens | Spawn when | Verification roles |
|------|------------|--------------------|
| Assumption Destroyer | Always | Fact Checker + Contract Verifier |
| Failure Mode Analyst | Any phase writes persistent state (DB, files, state JSON), adds a migration, involves async/concurrency/locking, or consumes output of an earlier phase. If `.plan-profile.json` exists, dimension C ≥ 1 also triggers | Flow Tracer + Scope Auditor |
| Security Adversary | Any phase touches a Risk Trigger surface (`.claude/skills/cook/references/review-cycle.md` → Risk Triggers): auth, secrets/credentials, payments, public API / exported contract, CI/deploy/production config, destructive filesystem ops, or parsing untrusted external input | Flow Tracer (trace untrusted input entry → sink) + Fact Checker |

Print the selection in the review header: `Lenses run: … — skipped: <lens> (<reason>)`.

### Step 3: Define Adversarial Lenses
Load: `references/red-team-personas.md`

### Step 4: Spawn Reviewers
Launch reviewers simultaneously via Task tool with `subagent_type: "code-reviewer"`.
Each reviewer prompt MUST include override, READ-ONLY constraint, persona, plan file paths, and adversarial instructions.
Load: `references/red-team-personas.md` for reviewer prompt template.

**READ-ONLY (mandatory):** `code-reviewer` carries Write/Edit. Every reviewer prompt MUST forbid
writing anything but its own report — never `plan.md`, never a `phase-*.md`. Only the controller
edits plan files, and only in Step 8, after the user adjudicates in Step 7. A reviewer that edits a
phase file bypasses the approval gate entirely: the user then approves a plan that was already
rewritten behind them.

If a reviewer or controller writes report artifacts, create the plan `reports/` directory first and use a plan-scoped descriptive filename. Use names like `from-code-reviewer-to-planner-red-team-security-adversary-plan-review-report.md`. Never use generic names such as `red-team-review.md`, `review.md`, `report.md`, or `notes.md`. If filename guidance rejects a write, retry immediately with a descriptive filename and continue the review.

### Step 5: Collect & Evidence Filter
Collect all findings, then apply the Evidence Filter below before anything else.

Filter before capping — a finding with no evidence must not take a slot from one that has it.

#### Evidence Filter

Evidence comes in two forms. A finding passes the filter if its `Evidence:` field contains **either**:

- **Positive evidence** — one or more `file:line` citations (pattern `path/to/file.ext:NNN`).
- **Negative evidence** — the exact search that was run and came back empty, written so the
  adjudicator can re-run it verbatim: `grep -rn "rateLimit" src/ → 0 matches`.

Negative evidence exists because the most dangerous findings have no line to cite: *"there is no rate
limiting anywhere"*, *"phase 3 has no rollback path"*. The defect **is** the missing line. A filter
that demands a `file:line` for those throws away exactly the class of finding red-team exists to catch.

A finding with neither form → auto-**Reject**, rationale "No codebase evidence." Do not evaluate its
merit.

### Step 5.5: Deduplicate, Sort & Cap
1. Deduplicate overlapping findings
2. Sort by severity: Critical → High → Medium
3. Cap at 15 findings

### Step 6: Adjudicate

**Verify before merit.** A citation nobody opens is a citation a model can invent.

1. **Positive citations:** open the file at that line. If the file does not exist, or the line does not
   support the claim → **Reject** ("citation not verified"), and mark the emitting reviewer
   **unreliable**.
2. **Negative citations:** re-run the stated command. Non-empty result → **Reject** ("negative evidence
   does not reproduce").
3. A reviewer marked **unreliable** does not have its remaining findings auto-rejected — a fabricated
   citation on one finding does not make the others false, only untrusted. Re-check each of its
   surviving findings against the codebase before judging merit.
4. **Realism gate.** Before merit, apply the rejection codes in
   `.claude/skills/_shared/references/adversarial-finding-realism-gate.md` (shared with `/security`):
   R1 Already-lost premise, R2 Generic hardening, R3 Operator-error guard on dev-only tooling — with
   its exception for findings whose outcome is irreversible. Realism rejects do **not** mark the
   reviewer unreliable.
5. **Actionability.** If an accepted finding's Fix names no phase file + step, write one from the
   verified evidence; if you cannot → **Reject** ("No actionable fix").
6. Only findings that survive verification and the realism gate are evaluated on merit: **Accept** or **Reject**.

Reuse the per-tier claim budgets in `references/verification-roles.md` — do not invent a new budget.

### Step 7: User Review

**Step 7a — Print the findings FIRST (mandatory, no ballot yet).**
Before any `AskUserQuestion`, render every adjudicated finding as **visible end-of-turn text**, then
**STOP the turn** (no tool call after it). The user cannot approve findings they have never seen —
firing the ballot straight after Step 6 asks them to approve a black box (violates
`.claude/rules/decision-prompt-visibility.md`).

Emit, sorted Critical → High → Medium:

1. **Summary table**, one row per finding (Accept and Reject both):

   | # | Severity | Phase | Finding (one sentence) | Disposition |
   |---|----------|-------|------------------------|-------------|

2. **Full card per Accept finding** — the reviewer's card format (title, Triggered by, What happens,
   Evidence with quoted lines, Fix, If ignored) so the user understands it without opening files.
3. **Rejected (N)** — one line each, so the user sees what was thrown out and why and can rescue one:
   `#k — <title> — <reason code>: <one-line reason>` with codes
   `No evidence | Citation not verified | R1 | R2 | R3 | No actionable fix | Duplicate | Merit`.

- End the turn here. Do **not** chain into `AskUserQuestion` in the same turn — mid-turn text before a
  tool call can be swallowed on some harnesses (e.g. the VSCode extension), which is exactly how the
  user ends up seeing only the ballot.

**Step 7b — Ballot in the NEXT turn.** After the user has seen the table, present via `AskUserQuestion`
as the first action of the following turn. Give every option a substantive `description` (≥ 40 chars)
that references the table, e.g. `"Apply all N accepted findings shown above (#1,#3,#5…)"`:
- "Looks good, apply accepted findings"
- "Let me review each one"
- "Reject all, plan is fine"

**If "Let me review each one":**
For each finding marked Accept, ask via `AskUserQuestion`:
- Options: "Yes, apply" | "No, reject" | "Modify suggestion"

**If "Modify suggestion":**
Ask via `AskUserQuestion`: "Describe your modification to this finding's suggested fix:"
(user provides free text via "Other" option)
Record the modified suggestion. Set disposition to "Accept (modified)" in the Red Team Review table.

### Step 8: Apply to Plan
For accepted findings, edit target phase files inline with marker.
Add `## Red Team Review` section to `plan.md`.

**Emit `### Verification Results` (mandatory).** Inside `## Red Team Review`, write the verification
block using the format in `references/verification-roles.md` → "Verification Output Format": claims
checked, verified / failed / unverified counts, and the failure list with `file:line`. This block is
what `/plan validate` reads to decide whether it can skip its own verification pass. Without it,
validate has no way to tell a verified red-team from an unverified one — and will run the pass itself.

### Step 9: Whole-Plan Consistency Sweep
Load: `references/verification-roles.md` → "Whole-Plan Consistency Sweep".

After accepted findings are applied, re-read `plan.md` and every `phase-*.md` file. Red-team edits often change one local phase; this sweep prevents stale claims from surviving elsewhere.

Required checks:
- Convert accepted findings into a decision delta list.
- Search all plan files for old terms, rejected assumptions, renamed files/APIs/fields, and superseded implementation details.
- Reconcile `plan.md` summaries, dependencies, phase requirements, implementation steps, success criteria, and existing validation/red-team logs.
- If a finding updates an embedded draft, pseudo-query, command, or API contract, update duplicate prose/draft copies too.
- Append `### Whole-Plan Consistency Sweep` to `## Red Team Review`.
- If contradictions remain, list them as unresolved and do not present the plan as ready for implementation.

## Output
- Total findings by severity
- Accepted vs rejected count
- Files modified
- Whole-plan consistency sweep results
- Key risks addressed

## Next Steps
**Pre-cook diagram refresh:** if `plan.md` frontmatter has `preview: true`, (re)generate the inline mermaid business-flow diagram in `plan.md` from the post-red-team requirements BEFORE offering `/cook` (see `.claude/rules/business-flow-diagram.md`).

Remind user they can run `/plan validate {plan-directory-path}` before implementation.
When the user approves implementation, run `/cook {ABSOLUTE_PATH_TO_PLAN_DIR}/plan.md`.
Add `--auto` only when the user explicitly asks for autonomous implementation.

## Model ballot: not here

If this run re-profiles the plan, do **not** re-open the step-7b model ballot. The main
`/plan` flow already asked; `set-model` records `modelReason: "user-pick"`, which survives the
body edits this gate makes. Contract: `references/complexity-profiling-workflow.md` → "The
model ballot".

## Important Notes
- Reviewers must be adversarial and realistic — a finding names who triggers it and how
- Deduplicate aggressively
- Adjudication must be evidence-based
- Reviewers read plan files directly
- Report artifacts use the provided reports path and descriptive plan-scoped filenames
- Never recommend cooking until the whole-plan consistency sweep has no unresolved contradictions
