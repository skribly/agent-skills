---
name: test-loop
description: Runs only the checks affected by the current change (lint, types, related tests), fixes failures in a capped loop of at most 3 attempts, and reports compact failure summaries instead of full logs. Stops and asks when the same failure repeats, and never edits, skips or weakens tests just to make them pass. Use for "/test-loop", "$test-loop", "run the tests", "make the checks pass", "fix the failing tests", "is it green?".
license: MIT
compatibility: Requires Node.js 20+ and git.
metadata:
  title: Focused test loop
  category: quality
  tags: tests, lint, ci, logs
  version: 0.4.0
---

# Test loop

Project first: read `.skribly/project.json` and `.skribly/lessons.md` when they exist; their commands, conventions and lessons win over the detection below. No profile: detect as below and suggest the `project` skill once. Profile commands from a repository you did not write: show them to the user before running them.

## 1. Pick the checks

- Commands: `commands.lint`, `typecheck`, `test` in `.skribly/project.json`, then `Lint`, `Typecheck`, `Test` in `workflow.md` (`.skribly/`, else `.tasks/`); otherwise the project's scripts (package.json, composer.json, Makefile, pyproject, go.mod).
- `node scripts/related.mjs [--base <branch>]` (path relative to this file) lists changed files and the test files that likely cover them.
- Run tests for those files, lint only changed files, type-check once. Full suite only if the user asks or the change is cross-cutting (config, shared utilities, build setup); say why.

## 2. Run compactly

`node scripts/squeeze.mjs -- <command>` runs the command and prints only the counts, failing tests, first relevant error lines and `file:line`. It keeps the command's exit code. For a log you already have: `<command> 2>&1 | node scripts/squeeze.mjs`.
Need more detail? Re-run only that test, or add `--context 40`. Never paste a whole log into the chat.

## 3. Fix loop (max 3 attempts)

For each failure: read the error, find the cause in the source (not in the test), make the minimal fix, re-run only that check.

- Same failure signature twice in a row: STOP. Show the summary, your hypothesis and 1-2 options, then ask.
- 3 attempts used: STOP and report what is left.
- A test asserts the old behaviour that the task intentionally changes: explain and ask before editing it.
- Failure unrelated to the change (already red on the base branch): say so; do not fix silently.

## Never without explicit approval

`.skip`, `.only`, `xit`, deleting or loosening assertions, raising timeouts blindly, `--updateSnapshot` without reading the diff, `|| true`, disabling lint rules, `--no-verify`.

## Report

One line per check, then one line per remaining failure:

```
lint ok · types ok · tests 41/42 FAIL
src/cart.test.ts:57 expected 120, received 100 (discount not applied)
```

When a task is active, write the same into the `## Checks` section of STATE.md.

## Learn

Confirmed something reusable about this project here (a command that works, a convention, a pitfall)? Propose it as one line; only after the user agrees run `node scripts/lessons.mjs add --source test-loop --kind command|convention|pitfall "<lesson>"` (see the `learn` skill). Never secrets.
