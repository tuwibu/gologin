# Visual-Fidelity Phase Structure

How to decompose work whose acceptance is "the UI matches a reference image": mockup/pixel
parity, replicating a design or screenshot, restyling screens to a design system.

## When it applies

The plan's acceptance criterion compares rendered UI against a reference (mockup, Figma export,
screenshot, PNG) — not just "build a screen". Signals: "khớp mockup", "pixel", "giống thiết kế",
"style-diff", "visual regression", a folder of reference images.

## Why this shape

Reading images is where Opus 5.5 is clearly stronger: it locates position-dependent differences
(spacing, alignment, which element is off) far more precisely than earlier models, at low effort.
Applying a known CSS fix that a mechanical gate then confirms is ordinary coding, where Sonnet 5.5
is within a couple of points of Opus at half the price.

Without this split every fix phase re-reads screenshots on its own, eyeballs the same shared
token problem dozens of times, and patches it locally per screen — slow, expensive, and the
screens drift apart.

## The structure

| # | Phase | Model | Frontmatter |
|---|---|---|---|
| 0 | Mechanical gate (only if none exists) — a script that diffs computed styles/pixels and **exits non-zero** on mismatch | scored (usually sonnet) | — |
| 1 | **Visual audit** — run the gate on every in-scope screen and theme, compare each image pair, write the inventory below. No product code changes | opus | `visual-review: true` |
| 2 | **Shared-layer fixes** — tokens, primitives, shared components named by the inventory's root-cause groups | scored (usually sonnet) | — |
| 3..n | **Screen-group fixes** — at most 3 screens per phase; fix exactly the inventory rows for those screens; done when the gate exits 0 for them | scored (usually sonnet) | — |
| last | **Final sweep** — rerun the gate on everything (shared fixes can regress screens that passed), compare all image pairs again, fix the residue | opus | `visual-review: true` |

`visual-review: true` makes the rubric floor the phase at `opus`
(`.claude/hooks/lib/phase-rubric.cjs`, gate `visual-review:min-opus`) — an audit writes only
markdown and would otherwise score as cheap docs work. Do not set it on fix phases.

Phase 2 is mandatory whenever the audit finds a root cause shared by more than one screen. Fix
phases must not patch a shared problem locally.

## The inventory (phase 1 output)

One file in the plan dir, e.g. `visual-diff-inventory.md`, that a fix phase can act on without
opening an image:

```markdown
## Root-cause groups
| Group | Cause | Fix at | Screens affected |
|---|---|---|---|
| G1 | `--surface-2` maps to the wrong token in light theme | `tokens.css` | 14 |

## Per-screen rows
| Screen | Theme | Selector | Property | Reference | App | Group | Suspected source |
|---|---|---|---|---|---|---|---|
| settings | light | `.panel-header` | padding-top | 12px | 16px | — | `settings.css` |
| settings | dark | header icon | missing (layout-only) | present | absent | — | `SettingsHeader.tsx` |
```

Rows the gate cannot express (layout, icons, text, element order) are written from the image
comparison and marked as such — these are the main reason the audit runs on opus.

## Fix-phase rules

- Input = the inventory rows for its screens (+ the groups already fixed in phase 2).
- No screenshot eyeballing inside the loop: the gate is the check. The phase's
  `## Verification` is the gate command for its screens.
- A row that resists 5 gate runs is handled by the stuck ladder (`cook/references/subagent-patterns.md`
  → "When a developer is stuck"), which re-spawns on opus.

## Final-sweep rules

- Rerun the gate on **all** screens and themes; it is the ground truth, not the earlier reports.
- Prompt it to refute ("find what still differs — assume something does"), never to confirm.
- A large residue means the audit missed something: report it in the phase output rather than
  silently absorbing a second audit's worth of fixes.
