# Adversarial Finding Realism Gate

Shared by `/plan red-team` (findings about a plan) and `/security` (findings about code). Both run
adversarial reviewers; both drift toward findings that are theoretically true and practically
worthless. This file is the single definition of what gets thrown out and how a kept finding must
read. Change it here, not in the skills.

Grounding: `.claude/rules/review-audit-self-decision.md` §2 — validate a finding against the real
threat model before acting on it.

## Every finding names its trigger

A finding must state **who or what triggers it** and **the concrete path** through the code (or the
code the plan adds/changes) that leads to the harm:

- Actor: end user | external attacker | authenticated user exceeding their role | operator mistake |
  bad/unexpected data | concurrent run — plus what access that actor already has.
- Path: entry point → what the code does → the observable consequence.

No actor or no path → it is a worry, not a finding.

## Rejection codes

Applied after evidence is verified and before merit is judged. A realism reject does **not** mean the
reviewer fabricated anything — do not mark the reviewer unreliable for it.

| Code | Reject when | Example |
|---|---|---|
| R1 Already-lost premise | The trigger needs access that already wins: editing env vars, writing to the repo, a shell on the host, a foothold inside the container | "check `DB_URL` contains the project name"; "secret in argv is visible in the process list"; "attacker inside the container can read env" |
| R2 Generic hardening | The fix is not tied to a surface the change adds, modifies, or exposes — a checklist item, not a defect | "add rate limiting", "validate all input", "add security headers" with no reachable abuse path |
| R3 Operator-error guard on dev-only tooling | Protects a developer from their own config mistake in a tool only developers run | "warn if the local DB URL points somewhere unexpected" |

**R3 exception:** keep the finding when the feature under review IS that guard, or the outcome is
irreversible (write/delete on a production database, data sent to a third party) through a path the
change creates.

Rejected findings stay visible to the user — one line each, `#k — <title> — <code>: <reason>` — so a
wrong reject can be rescued.

## Writing rules for a kept finding

The reader is a developer who has not opened the cited files.

- Title: one plain sentence, "If …, then …".
- What happens: 2-4 numbered steps — trigger → what the code does → consequence someone would see.
- Evidence: `path:line` plus the 1-5 quoted lines, plus one sentence on what they prove. For an
  absence: the exact command, its empty result, and what that means.
- Fix: the exact change and where it goes (file + line, or phase file + step), as before → after.
  Banned without naming the exact check and its location: "add validation", "harden", "consider",
  "ensure proper", "follow best practices".
- If ignored: the consequence, plus likelihood — common | needs a rare condition | only if already
  compromised.
- Expand every abbreviation on first use (CRIT, P4, DSN, IDOR, SSRF…). Write sentences; do not chain
  `→` in place of a sentence.
- Zero findings is a valid answer. A padded list costs the reviewer credibility.
