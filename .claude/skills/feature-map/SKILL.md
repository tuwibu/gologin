---
name: feature-map
description: "Write and keep fresh docs/feature-map.md: the AI-facing map from each product feature to the files and symbols that implement it (UI, API/service, domain, storage, tests), plus recipes for recurring changes and where shared helpers live. Use before git to record features a change added, moved or removed, or to bootstrap the map for an existing codebase, so later sessions read one file instead of grepping."
license: MIT
argument-hint: "[update|init|check] [--since <ref>]"
when_to_use: "Use as the step before /git in a workflow chain (records what the change did to the feature map), when docs/feature-map.md is missing or stale, or when the user asks for a feature map / where-is-what doc. Not for human product docs (use /docs) or per-service API references (use /docs services)."
user-invocable: true
category: utilities
keywords:
  - feature-map
  - documentation
  - codebase-map
  - navigation
  - context
  - reuse
related:
  - docs
  - scout
  - git
metadata:
  author: claudex-kit
  version: "1.0.0"
---

# /feature-map — Feature → Code Map

One file, `docs/feature-map.md`, that answers "to change feature X, which files and symbols do I
open?" and "is there already a helper for this?". Agents read it first and grep only for what it
does not cover, which costs far less context than discovering the layout on every task.

## Output contract

- **One file:** `docs/feature-map.md` (base dir = `paths.docs` in `.ck.json`, default `docs`).
  Split only when it passes `docs.maxLoc` (default 800) lines: `docs/feature-map/index.md` plus one
  file per **area** (never one per feature). Create no other doc files.
- **AI-facing, English** for tables and citations (grep accuracy). A feature's name may carry the
  product's UI label in its own language.
- **Cite by path + symbol, never line numbers:** `` `src/orders/order-service.ts` ``,
  `` `src/orders/order-service.ts#OrderService.cancel` ``, directories end with `/`. Line numbers rot
  on every edit or file merge; symbols survive. Always repo-relative paths.
- **Never invent.** Every citation must pass `scripts/check-feature-map.cjs`.

### File layout

```markdown
---
commit: <git rev-parse HEAD at write time>
updated: <YYYY-MM-DD>
---
# Feature Map

> Read before changing code: find the feature row, open the cited files. Missing row → grep, then add it.

## <Area>            (e.g. Sessions, Billing, Auth — the product's own grouping)
| Feature | UI | Entry (API / command / job) | Domain logic | Storage | Tests |
|---|---|---|---|---|---|
| Cancel order | `web/src/orders/order-detail.tsx` | `api/orders/routes.ts#cancelOrder` | `src/orders/order-service.ts#OrderService.cancel` | `src/db/orders-repo.ts#markCancelled` | `src/orders/order-service.test.ts` |

## Recipes
### Add an API endpoint
1. Route in `api/<area>/routes.ts`, handler calls the domain service — no logic in the route.
2. ...

## Shared helpers
| Need | Use | Not |
|---|---|---|
| Money rounding | `src/core/money.ts#roundMinor` | `Math.round` on floats |

## Conventions
- Where new code of a feature goes (the existing file of its domain/prefix), test placement, naming.
```

Rules for rows:
- A row is a **capability a user or client can exercise**, not a file. One row per feature.
- `-` for a layer the feature does not have. At most 3 citations per cell; cite the entry symbol,
  not every helper it calls.
- Recipes cover the changes this codebase repeats (new endpoint, new screen, new setting, new table,
  new background job, new test using the existing fixtures). Ordered steps, paths, the command that
  regenerates anything generated (bindings, clients, migrations).
- Shared helpers: the helpers that already exist for cross-cutting needs, so new code reuses them.

## Modes

### `update` (default; the chain step before `/git`)

1. Map missing → `AskUserQuestion` (header `Feature map`): `Init now` (run `init`) / `Skip`
   (end; the chain continues to `/git`).
2. Range: `--since <ref>`, else the `commit:` in the frontmatter. Collect
   `git diff --name-status <ref>` (working tree included) and the commit subjects in the range.
3. Classify each changed path: **new feature** (new entry point, screen, command, job, table),
   **moved/renamed/merged/deleted** file or symbol, **new shared helper**, **new recurring
   pattern** (recipe), or **internal only** (no row changes).
4. Edit only the affected rows / recipes / helper lines. Do not rewrite untouched sections.
5. Bump `commit:` and `updated:`, run `check`. Nothing feature-relevant changed → only bump the
   frontmatter and say so in one line.

### `init`

1. Detect the stack and the entry-point kinds: routes/controllers, UI screens/pages, RPC or IPC
   bindings, CLI commands, jobs/workers, event handlers, migrations/schema.
2. List areas (top-level domains). For a large repo spawn one `Explore` agent (`model: "haiku"`)
   per 2-4 areas in parallel; each returns rows in the table format above, citations verified by
   opening the file. Small repo: scout directly.
3. Assemble the file, add Recipes, Shared helpers and Conventions from what the scouts saw.
4. Run `check`, fix every miss, then report.

### `check`

```bash
node .claude/skills/feature-map/scripts/check-feature-map.cjs [docs/feature-map.md]
```

Exit 0 = every cited path exists and every `#Symbol` appears in its file. Exit 1 = a list of
misses. It proves a citation exists, not that the row is complete — `update` keeps it complete.

## Chain position

`... → /docs → /feature-map → /git` (see `.claude/rules/workflow-chaining.md`). Pass to `/git`:
the changed files plus `docs/feature-map.md` when it changed. Commit it with the change it
describes (`docs:` type is fine; the file is not under `.claude/`).

## Report

≤ 5 lines: mode, rows added / changed / removed, check exit code, sections left unverified.
