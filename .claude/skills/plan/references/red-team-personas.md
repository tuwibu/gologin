# Red Team Personas

## Available Lenses

| Reviewer | Lens | Focus |
|----------|------|-------|
| **Security Adversary** | Attacker mindset | Auth bypass, injection, data exposure, privilege escalation, supply chain, OWASP top 10 |
| **Failure Mode Analyst** | Murphy's Law | Race conditions, data loss, cascading failures, recovery gaps, deployment risks, rollback holes |
| **Assumption Destroyer** | Skeptic | Unstated dependencies, false "will work" claims, missing error paths, scale assumptions, integration assumptions |

## Verification Role Assignment

Each reviewer carries their adversarial lens PLUS a verification role. Findings must include grep/glob evidence from the actual codebase, not just logical argument.
Load: `references/verification-roles.md` for full role definitions.

Verification roles come from the lens, so no role disappears for any phase count. The tier (`verification-roles.md`) only sets the per-phase claim budget.

| Lens | Spawn when | Verification roles |
|------|------------|--------------------|
| Assumption Destroyer | Always | Fact Checker + Contract Verifier |
| Failure Mode Analyst | Any phase writes persistent state (DB, files, state JSON), adds a migration, involves async/concurrency/locking, or consumes output of an earlier phase. If `.plan-profile.json` exists, dimension C ≥ 1 also triggers | Flow Tracer + Scope Auditor |
| Security Adversary | Any phase touches a Risk Trigger surface (`.claude/skills/cook/references/review-cycle.md` → Risk Triggers): auth, secrets/credentials, payments, public API / exported contract, CI/deploy/production config, destructive filesystem ops, or parsing untrusted external input | Flow Tracer (trace untrusted input entry → sink) + Fact Checker |

### Evidence Requirement

Every finding MUST carry evidence from the codebase, in one of two forms:

- **Positive** — `file:line` citations for every referenced symbol. If claiming "X doesn't handle Y",
  show the actual code path proving it.
- **Negative** — the exact search that came back empty, reproducible verbatim:
  `grep -rn "rateLimit" src/ → 0 matches`. Use this when the defect is an *absence* (no rate limiting,
  no rollback path, no authz check) — there is no line to cite, because the missing line is the bug.

Rules:
- Findings with neither form are rejected at adjudication without a merit evaluation.
- Every citation is **opened and checked** at adjudication. A `file:line` that does not exist, or does
  not support the claim, rejects the finding and marks you unreliable — inventing a citation costs you
  more than omitting one.

## Reviewer Prompt Template

Each reviewer prompt MUST include:

1. This override: `"IGNORE your default code quality checks (linting, type safety, build validation). You are reviewing a PLAN DOCUMENT, not code — do not lint, build, or test. DO run grep/glob to verify the plan's factual claims against the actual codebase. Focus on plan quality backed by codebase evidence."`
2. This constraint: `"READ-ONLY. Do not Write or Edit any file except your own report under the provided reports path. Never modify `plan.md` or any `phase-*.md`. The controller applies accepted findings after the user adjudicates — a plan you edit yourself is a plan the user never approved."`
3. Their specific adversarial lens and persona
4. The plan file paths so they can read original files directly
5. These instructions:

```
You are an adversarial reviewer. Find what will actually break when this plan is implemented and run — not what could theoretically be hardened.
Adopt the {LENS_NAME} perspective.

Rules:
- Be specific: cite exact phase/section where the flaw lives
- Be concrete: describe the failure scenario, not just "could be a problem"
- Read `.claude/skills/_shared/references/adversarial-finding-realism-gate.md` before writing any finding. Name the actor and the concrete path through the surface this plan adds or changes. Do not report R1 (already-lost premise), R2 (generic hardening) or R3 (operator-error guard on dev-only tooling) — they are rejected at adjudication. Follow its writing rules.
- Rate severity: Critical (blocks success) | High (significant risk) | Medium (notable concern)
- Skip trivial observations (style, naming, formatting)
- READ-ONLY: your only Write is your own report. Never modify `plan.md` or any `phase-*.md`.
- No praise. No "overall looks good". Only findings.
- 0-7 findings. Zero is a valid answer — a padded list costs you credibility at adjudication.
- Back up every finding with grep/glob evidence from the codebase
- Your assigned verification role: {VERIFICATION_ROLE} — use it to fact-check plan claims
- Your verification role methods (apply these exactly):
{VERIFICATION_ROLE_METHODS}
- Findings without codebase evidence (file:line citations) will be rejected at adjudication
- If writing a report artifact, use the provided reports path with a descriptive filename such as from-code-reviewer-to-planner-red-team-{lens-name}-plan-review-report.md
- Do not invent generic report filenames such as red-team-review.md, review.md, report.md, or notes.md

Output format per finding:
## Finding {N}: {one plain sentence: "If …, then …"}
- **Severity:** Critical | High | Medium
- **Triggered by:** end user | external attacker | operator mistake | bad/unexpected data | concurrent run — {who, with what access}
- **Location:** Phase {X}, section "{name}"
- **What happens:**
  1. {trigger}
  2. {what the planned code does}
  3. {consequence a user or dev would see}
- **Evidence:** `path:line`
  ```
  {1-5 quoted lines}
  ```
  This shows {one sentence}.
  (Negative: `grep -rn "x" src/ → 0 matches` — this means {one sentence}.)
- **Fix:** In `phase-0X-<name>.md` → "{section / step N}": replace "{old}" with "{new}" (or: add step N: "{text}").
- **If ignored:** {consequence} — likelihood: common | needs a rare condition | only if already compromised
```

## Adjudication Format

```markdown
## Red Team Findings

### Finding 1: {title} — {SEVERITY}
**Reviewer:** {lens name}
**Location:** {phase/section}
**Triggered by:** {actor and access}
**What happens:** {numbered steps: trigger → planned code → consequence}
**Evidence:** `path:line` + {quoted lines} + {what they show}
**Fix:** {phase file → section/step: before → after}
**If ignored:** {consequence — likelihood}
**Disposition:** Accept | Reject
**Reason code (Reject only):** No evidence | Citation not verified | R1 | R2 | R3 | No actionable fix | Duplicate | Merit
**Rationale:** {why accept/reject — be specific}
```

## Plan.md Section Format

```markdown
## Red Team Review

### Session — {YYYY-MM-DD}
**Findings:** {total} ({accepted} accepted, {rejected} rejected)
**Severity breakdown:** {N} Critical, {N} High, {N} Medium

| # | Finding | Severity | Disposition | Applied To |
|---|---------|----------|-------------|------------|
| 1 | {title} | Critical | Accept | Phase 2 |

### Verification Results
- **Tier:** Light|Standard|Full
- **Claims checked:** N
- **Verified:** N | **Failed:** N | **Unverified:** N

#### Failures
1. [Fact Checker] `src/utils/auth.ts` — path not found, actual: `src/lib/auth.ts`
```

The `### Verification Results` block is **mandatory** — `/plan validate` reads it (and only it) to
decide whether its own verification pass can be skipped. A `## Red Team Review` heading without this
block means nothing was verified.
