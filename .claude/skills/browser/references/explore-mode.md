# EXPLORE Mode — agent-browser CLI over CDP

> Referenced from `SKILL.md` § "EXPLORE mode". No file is written by this mode — it drives a
> throwaway Chrome through the `agent-browser` CLI. The CLI documents its own command surface at
> runtime; this reference holds only what the binary's own docs don't cover: this skill's laws.

## 1. Install

```bash
npm i -g agent-browser
```

No `agent-browser install` step needed — this skill drives it with `--cdp` against the Chrome
already spawned by `scripts/launch-chrome.sh` (phase 1 launcher), so there's no second Chromium
download.

## 2. G1 — named session, always, first

**Mandatory, before any example below.** The default `agent-browser` session is shared machine-wide
— skipping `--name` (or `AGENT_BROWSER_SESSION`) hijacks whatever tab another agent (or another run
of you) already has open.

```bash
export AGENT_BROWSER_SESSION=<task-slug>
bash .claude/skills/browser/scripts/launch-chrome.sh --name <task-slug>
```

Every command in this session must carry the same name/session — never fall back to the default.

## 3. Core loop

```
open <url>  ->  snapshot -i  ->  click @eN  ->  re-snapshot after every page change
```

`snapshot -i` returns the interactive accessibility tree with `@eN` refs for each actionable
element. Act on a ref, then re-snapshot before acting again — the page has moved.

## 4. G2 — `@eN` refs die on page change, never write them to a file

Refs are reissued **per snapshot**. A ref from the last snapshot is meaningless after navigation,
a DOM update, or a re-render. Never persist an `@eN` into a script, a report, or a follow-up
message expecting it to still resolve — always re-snapshot and re-resolve. This is the counterpart
to SCRIPT mode's text-matcher ban (`script-mode.md`): nothing text- or ref-derived from EXPLORE
ever gets committed.

## 5. G5 — invoke via the wrapper, never the npm shim directly

```bash
# POSIX / macOS / Linux
bash .claude/skills/browser/scripts/ab.sh <command>

# Windows
powershell -ExecutionPolicy Bypass -File .claude\skills\browser\scripts\ab.ps1 <command>
```

The raw `agent-browser` npm shim hangs in Git Bash on Windows. `ab.sh`/`ab.ps1` call the platform
binary directly with stdout/stderr redirected and pass through the real exit code — always go
through them, never invoke the shim.

## 6. G6 — binary missing, downgrade

`ab.sh` exits `3` (not installed) or `4` (unsupported platform) → report it to the user and
downgrade the task to SCRIPT mode (`references/script-mode.md`). Never fail the whole run over a
missing optional binary.

## 7. Everything else — ask the binary

```bash
bash .claude/skills/browser/scripts/ab.sh skills get core          # workflow + patterns
bash .claude/skills/browser/scripts/ab.sh skills get core --full   # full command reference
bash .claude/skills/browser/scripts/ab.sh skills list              # all installed skill packs
```

Command list, flags, and output shapes change with the binary version — copying them here would
drift the moment `agent-browser` ships an update. Ask it directly instead.

## 8. Cloud warning — `-p browserbase`

Passing `-p browserbase` (or any cloud provider flag) routes the **entire browsing session**
through a third party, not just the one command. Public-site browsing only. Never use it for a
real-account login flow — the third party would see the credentials and the session.

## 9. Telemetry — confidence level from phase 1

No telemetry, analytics, or phone-home mechanism is documented anywhere in the public
vercel-labs/agent-browser repo — notably unlike Vercel's own CLI, which does document telemetry
and DISABLE_TELEMETRY/DO_NOT_TRACK opt-outs. The absence of a documented mechanism is evidence, not
proof: the shipped binary was not independently strings- or network-audited. Treat local `--cdp`
use as opening only the CDP port you gave it; no other outbound endpoint was found in public docs.

## 10. Turning an @eN into a durable selector

This is the **only legitimate way** to carry an EXPLORE result into a file — the counterweight to
G2 (§4), not an exception to it. `@eN` itself never gets written down; what gets written is the
durable selector chain this procedure derives from it.

```bash
# 1. Find the element
bash .claude/skills/browser/scripts/ab.sh snapshot -i
#    → - button "Submit" [ref=e5]

# 2. Bridge the ref into a real DOM node, then build the chain
bash .claude/skills/browser/scripts/ab.sh focus e5
cat .claude/skills/browser/references/selector-chain-probe.js | bash .claude/skills/browser/scripts/ab.sh eval --stdin
#    → ["[data-testid=\"submit\"]",
#       "form[action*=\"/login\"] button[type=\"submit\"]",
#       "form > button:nth-of-type(1)"]
```

Use `eval --stdin`, never inline `eval "$(cat ...)"` — the probe script is multi-line with quotes
and backticks, and inline shell interpolation for a script this size hangs the CLI (`eval --stdin`
is the CLI's own documented fix for exactly this). The returned chain — not the `@eN` — is what
goes into the SCRIPT-mode script.

`focus e5` moves browser focus onto the element; `selector-chain-probe.js` then reads
`document.activeElement` to recover it (only works for focusable elements — button, input,
textarea, select, links). For a non-focusable element, set `globalThis.__ckTarget` to a CSS
selector before the `eval` call instead. Full mechanics, sync contract, and shadow-DOM limitation:
`references/selector-chain-probe.js` header and `selector-strategy.md` §5.

## 11. Out of scope

Specialised skill packs (iOS Simulator, Electron, Slack, the lightpanda engine, the streaming
dashboard) are out of scope for this plan — load them on demand via `agent-browser skills get <name>`.
