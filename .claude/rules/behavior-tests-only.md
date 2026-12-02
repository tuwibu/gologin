# Behavior Tests Only

Tests in this project exist to lock business behavior: when a rule the business depends on
breaks, a test goes red. A test that cannot do that costs review time and maintenance, and
it breaks on harmless changes, which teaches everyone to ignore red tests.

Applies to every test written by `/plan --tdd` specs, `/cook` (including in-phase TDD),
`/fix`, `/test`, and the `tester` / `developer` agents.

## The check before writing a test

Name the business rule the test protects, in one sentence a product person would agree with
("an expired coupon is rejected at checkout", "a non-admin cannot see another tenant's
invoices"). If you cannot, do not write the test.

Then ask: **would this test fail if that rule broke, and stay green under a refactor that
keeps the rule?** Both must be yes.

## Write

- Business rules and their edge cases: limits, state transitions, permissions, money and
  quantity math, validation that protects data.
- Contracts other code or clients depend on: API response shape, error codes, events emitted.
- Each bug fixed by `/fix`: a regression test reproducing that bug.

Test through the public surface (endpoint, service method, exported function) with realistic
inputs, and assert on outcomes the user or caller can observe.

## Do not write

- **Config and constant echoes** — asserting a value equals what the code sets it to
  (`APP_LISTEN_HOST === '127.0.0.1'`, a timeout is 30s, an env default). The test restates
  the code; it fails only when someone changes the value on purpose.
- **Implementation details** — that a cache, helper, or private method was called, call
  counts, internal data structures, query shape. Test the effect (fresh data after the TTL,
  correct result), not the mechanism, unless the mechanism *is* the requirement.
- **Framework and library behavior** — that the router routes, the ORM saves, DI injects.
- **Trivial code** — getters/setters, pass-through wrappers, type-only modules, re-exports.
- **Snapshot or "it renders / it is defined" tests** with no assertion about behavior.
- **Tests written to raise a coverage number.** Coverage reports find untested business
  logic; they are not a target to fill.

## "Tests for current behavior" before a refactor

Characterization tests before a refactor cover the behavior the refactor must preserve —
the business outcomes of the code being changed — not every value and call the current code
happens to make.

## Existing tests

When an existing test of the kinds above fails because of an intended change, say so in the
report and propose deleting or rewriting it; do not delete existing tests without the user's
agreement (CLAUDE.md → NO UNSOLICITED REFACTOR).
