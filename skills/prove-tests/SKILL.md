---
name: prove-tests
description: Proves that the tests of a change can fail, by running them in a temporary copy with the change (must pass) and without it (must fail), and names every changed hunk that no test notices. Catches tests that agents write to match the code, tests that mock away what they check and bug fixes without a regression test. Use for "/prove-tests", "$prove-tests", "do these tests really test the change?", "would the new tests go red if the change was taken out?", "which of my changes does no test notice", after writing tests and before a review or merge. Never changes the working tree.
license: MIT
compatibility: Requires Node.js 20+ and git; the project's own test command.
metadata:
  title: Prove the tests can fail
  category: quality
  tags: tests, regression, evidence, review
  version: 0.5.0
---

# Prove the tests can fail

Project first: read `.skribly/project.json` and `.skribly/lessons.md` when they exist; their commands, conventions and lessons win over guesses. No profile: suggest the `project` skill once.

A green test proves something only when it is red without the change. The script does both runs in a temporary copy; the working tree is never written to.

## Steps

1. Pick the smallest command that runs the tests of this change (one file or one name filter, not the whole suite). It has to run once and exit: no watch mode.
2. `node scripts/prove.mjs -- <test command>` (path relative to this file), for example `-- npx vitest run src/cart.test.ts` or `-- python3 -m pytest tests/test_cart.py`. The change is everything since the fork point of develop or main, committed or not; `--base <ref>` sets another start (`--base HEAD` for uncommitted work only).
3. Read the verdict:
   - **proved**: red without the change. When it adds "only because a file, an export or a name is missing", the tests import something new and may still check nothing about it: go to step 4.
   - **not proved**: the tests pass without the change. Say it plainly, then fix the test: assert the result a user of the code sees, with the input that was wrong before, and mock only the outside world.
   - **inconclusive**: the tests fail in the copy with the change too. A test that needs an ignored file gets it with `--with <path>`; ask before naming a file that holds secrets.
4. `--each` takes the hunks out one at a time (12 by default, `--max <n>`). For a hunk **no test notices**: add a test when it changes behaviour, say why not when it is a log line, a type or a style, or delete the hunk when nothing needs it.
5. After fixing a test, run the same command again. Stop after 3 rounds and report what is left.

## Limits to say out loud

- Red without the change shows that the tests react to it, not that they check everything (`review` and `guide-tests` do that).
- A flaky test makes both answers worthless: when a verdict surprises you, run it twice.
- `node_modules`, `vendor` and virtual environments are linked, not copied (a folder with a changed file is copied): a test that writes into them writes into the originals.
- Tests against a running server or a shared database do not see the copy; for those use `verify` or `e2e-check`.

## Report

```
command: npx vitest run src/cart.test.ts
with the change: pass · without the change: fail (expected 90, received 100)
hunks: 3 of 4 noticed · src/cart.ts:88-90 (the empty cart) has no test
Verdict: proved, 1 gap -> added "an empty cart costs nothing"
```
