# Package Cohesion

A directory that keeps absorbing new files turns into a dump: one flat package with dozens of
unrelated files. This rule says when new code goes into its prefix file or a sub-package, and the only two
ways existing files may be moved to make room. Single source of truth — `CLAUDE.md`,
`AGENTS.md`, `development-rules.md`, `developer.md` and the reminder hooks point here.

## Threshold

A directory is **crowded** when either holds:

- **>= 40 source files** in the directory (tests, generated files and configured excludes not counted), or
- **>= 8 files sharing one prefix** (a prefix cluster, e.g. `order-*.ts`, `order_*.go`) — a merge signal: that code belongs in the prefix file (≤ 2,000 lines), not in more files.

Defaults only. Tune at `.claude/.ck.json` -> `hooks["package-cohesion-warning"]`.
Check a directory by hand: `node .claude/hooks/package-cohesion-scan.cjs scan <dir> --json`.

## New code

When the prefix already exists, add the code to the existing prefix file (≤ 2,000 lines, the Read
limit; tests in its paired test file). No new file, no sub-package.

When the code is a NEW prefix and the directory has >= 40 source files, put the new file in a
sub-package named after the domain, not the flat dir. Never add a new file to a crowded flat
directory. A sub-package is also right for a real domain boundary.

## Existing files: never moved, except

Moving an existing file is a refactor the user must have authorised (CLAUDE.md -> NO
UNSOLICITED REFACTOR). Exactly two cases authorise it:

1. A phase named `split-<pkg>-package` inside a plan the user approved.
2. A `/restructure` the user invoked.

Outside these, leave old files where they are and report the crowding as a proposal.

A split phase moves **only the cluster the new file joins** — not the whole directory, not
neighbouring clusters. Follow the move through every callsite (imports, re-exports, tests,
build config).

## Go

- The child package must **not import the parent** package. Go forbids import cycles.
- If the split would create a cycle -> **stop and ask the user**. Do not break the cycle by
  guessing (duplicating types, moving more files than the cluster).
- A private (lower-case) symbol the moved cluster and its old neighbours both need -> export
  it in the same split phase.

## Enforcement layers

| Layer | What it does |
|---|---|
| `package-cohesion-warning` hook | Warns when a write targets a crowded directory |
| `/plan` | Inserts a `split-<pkg>-package` phase before the phase that adds the file |
| `/restructure` | User-invoked, performs the split on request |
| This rule + reminder line | Tells the agent what to do; weakest layer, do not rely on it alone |
