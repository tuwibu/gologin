---
name: browser
description: "Drive a browser through one of three modes: EXPLORE (agent-browser CLI over CDP, no files), SCRIPT (Playwright/Puppeteer + stealth, committable .mjs), ATTACH (the user's real Chrome, privacy-gated). Use when the user says: browser, scrape, crawl, automate, stealth, bypass bot detection, headless, login, screenshot, capture api, explore, attach, reuse chrome."
license: MIT
argument-hint: "<natural language instruction> [--mode=explore|script|attach] [--name <name>] [--port <port>] [--lib=playwright|puppeteer] [--no-stealth] [--no-ghost]"
metadata:
  author: claudex-kit
  version: "2.0.0"
  engine: three-mode
---

# Browser Automation — three modes (EXPLORE / SCRIPT / ATTACH)

One skill, three ways to drive a browser. Pick the mode first (routing below), then follow the
matching block. EXPLORE drives a throwaway Chrome over CDP with no file written — best for probing
a flow, QA, one-off actions. SCRIPT generates a committable Playwright/Puppeteer script with stealth
and ghost-cursor — best for anything repeatable or CI. ATTACH connects to the user's real, logged-in
Chrome — privacy-gated, opt-in only.

## Tone Calibration
Match the session's coding-level if set. Default: explain each step in plain language; show launch
commands before running them. Match the user's language (Vietnamese in → Vietnamese out).

## Operating Laws
**YAGNI, KISS, DRY.** Named session always (G1). Stealth on by default in SCRIPT mode. Never touch
the user's real profile except in ATTACH mode with the privacy gate satisfied.

## Routing (ask in order, stop at the first "yes")

| # | Question | Mode |
|---|----------|------|
| 1 | Need the user's real cookies / logged-in account? | **ATTACH** |
| 2 | Must re-run (CI, scheduled) or need stealth Level 2+? | **SCRIPT** |
| 3 | Everything else (probe, QA, one-off) | **EXPLORE** |

EXPLORE and ATTACH share the same launcher; they differ only by `--user-data-dir` (G7 vs the user's
real dir). When unsure between EXPLORE and SCRIPT, start EXPLORE — promote to SCRIPT once the flow is
proven (the selector bridge in `references/script-mode.md` carries the work over).

One request may chain several actions ("log in, then screenshot the dashboard"). Route **once** at
the start, then execute the actions in the order the user said them — don't re-route per action.

## HARD-GATE (G1–G7) — laws, not suggestions

| # | Scope | Law |
|---|-------|-----|
| G1 | Global | Always a named session. The default session is machine-wide shared — it steals another agent's tab. |
| G2 | EXPLORE | Never copy an `@eN` accessibility ref into a file — refs die with the snapshot. |
| G3 | SCRIPT | ghost-cursor on every bot-checked click + a 2–4 tier selector chain + the text-matcher ban (below). |
| G4 | ATTACH | Read `Local State` only, redact email, `disconnect()` never `close()`. Full guide: `references/real-profile-attach.md`. |
| G5 | Windows | Call the platform `.exe` directly with stdout/stderr redirected (the npm shim hangs in Git Bash). `ab.sh` already does this. |
| G6 | Global | Missing `agent-browser` binary ⇒ downgrade to SCRIPT mode, never break the run. |
| G7 | EXPLORE/SCRIPT | Standardised user-data-dir: fixed parent folder + deterministically derived child name (via `resolve-profile-dir.sh`). |

## EXPLORE mode

Throwaway Chrome over CDP, no file written. Drive it with the `agent-browser` CLI through `ab.sh`,
which calls the platform binary directly (G5) and returns its real exit code.

```bash
# 1. Launch (or reuse) a named throwaway Chrome; prints the CDP port then the profile dir
bash .claude/skills/browser/scripts/launch-chrome.sh --name <name> [--port <port>]

# 2. Drive it — one command per action, using the port from step 1
bash .claude/skills/browser/scripts/ab.sh --cdp <port> <command>
```

- `launch-chrome.sh` dedups: already running on that port ⇒ reuse; running on another port ⇒ error.
- Get the CLI's own command list at runtime: `bash .claude/skills/browser/scripts/ab.sh skills get core`.
- Elements are addressed by `@eN` refs from the live snapshot — never write those into a file (G2).
- Downgrade rule (G6): `ab.sh` exit 3/4 (binary missing/unsupported) ⇒ switch to SCRIPT mode.
- Full command reference, telemetry note, and extra skill packs: `references/explore-mode.md`.

## SCRIPT mode

Playwright (default) or Puppeteer, stealth + ghost-cursor wired, script written to
`<projectRoot>/scripts/<name>.mjs` and committable.

```bash
# After generating the script into <projectRoot>/scripts/
node scripts/<name>.mjs
```

- Library pick, stealth install, ghost-cursor, anti-detect Levels 1–3, canonical snippets, recipes,
  auth reuse, and the full selector strategy: `references/script-mode.md`.
- Selectors are **written into a file**, so the text-matcher ban (below) is absolute here.
- SCRIPT is the downgrade target when the EXPLORE binary is unavailable (G6).

## ATTACH mode

Connect to the user's already-running Chrome (its real cookies, logged-in sessions). Privacy gate is
non-negotiable and unchanged.

**Activation:** user passes `--real-profile=<email-or-name>`, OR `AskUserQuestion` with the privacy
warning is answered "ATTACH real Chrome profile". Never infer from "login", "my account", "sign in".

**Guards (G4):** read only `<user-data-dir>/Local State`; hard ban on `Cookies`, `Login Data`, any
`*Password*` path; redact email before logging/displaying; `browser.disconnect()`, never `close()`;
no stealth plugin (apply a Level-2 init script instead).

Full flow, prerequisites, and snippets: `references/real-profile-attach.md`.

## Selector strategy (summary — full rules in `references/`)

Prefer stable **attributes**; a semantic/BEM class only after the generated-check; a scoped
`nth-of-type` path as last resort. Every important element gets a 2–4 selector fallback chain from
different signal families. Full ladder, generated-check heuristic, and `buildSelectorChain()`:
`references/selector-strategy.md` (SCRIPT specifics live in `references/script-mode.md`).

### Text-matcher ban (scope: selectors written into a file — SCRIPT mode, G3)

For any selector **persisted to a file**, `getByText`, `getByRole(role, { name })`, `:has-text(...)`,
`text=…`, `aria-label` / `aria-labelledby`, `title`, `alt`, `placeholder`, and button `value` used
as a name matcher are **absolutely banned** — every one is copy a translator or copywriter edits, so
the selector breaks on the next locale or wording change. Static attribute values are not text:
`[role="dialog"]`, `[type="submit"]`, `[autocomplete="email"]` are fine.

This ban applies to files only. EXPLORE's `@eN` refs are built on the accessibility tree (role +
accessible name) and are a legitimate transient handle within one session — the counterweight is G2,
which forbids ever copying an `@eN` ref into a file. So nothing text-derived is ever committed.

## Authoritative flow

```mermaid
flowchart TD
    A[Parse intent + flags] --> R{Routing question}
    R -->|real cookies needed| AT[ATTACH: connect real Chrome, G4]
    R -->|repeatable / stealth L2+| SC[SCRIPT: generate .mjs, G3]
    R -->|else| EX[EXPLORE: launch-chrome.sh + ab.sh]
    EX --> G6{binary present?}
    G6 -->|no| SC
    G6 -->|yes| J[Execute actions]
    SC --> J
    AT --> J
    J --> K[Report results + file paths]
```

## Output Style

- Plain narration of what happened, step by step.
- Tables for captured API calls / scraped data summaries.
- File paths for screenshots / videos / auth state / generated scripts.
- On failure: say what was seen (selector miss? bot wall? timeout?) and propose a fix. No raw stack
  dumps. Never bluff stealth coverage — test against `https://bot.sannysoft.com` and report reds.
