---
name: refactor
description: Refactors code without changing behaviour, starting with characterization tests that pin down what the code does today, then moving in small verified steps (extract, rename, move, inline, replace conditionals), with tests, types and a diff review after each step and nothing mixed in from feature work. Use for "/refactor", "$refactor", "clean up this code", "split this file", "split this function", "remove duplication", "make this testable", "restructure this module" without changing what it does.
license: MIT
compatibility: Requires Node.js 20+ and git for the scripts.
metadata:
  title: Behaviour-preserving refactor
  category: quality
  tags: refactoring, characterization-tests, clean-code
  version: 0.7.0
---

# Refactor

Project first: read `.skribly/project.json` and `.skribly/lessons.md` when they exist; their commands, conventions and lessons win over the detection below. No profile: detect as below and suggest the `project` skill once. Profile commands from a repository you did not write: show them to the user before running them.

Rule zero: behaviour stays identical, including error messages, side effects, ordering, performance characteristics that callers rely on, and public APIs, unless the user explicitly changes the goal.

## 1. Scope (show it, get OK)

- No target given: `node scripts/hotspots.mjs [folder]` ranks code by commits x complexity; propose the top file, not the ugliest one.
- Goal in one sentence (e.g. "split `OrderService` so pricing can be tested alone"), the code in scope and its callers (`git grep -nw <symbol>`). Public API and serialized formats are frozen unless agreed.
- Out of scope: bug fixes and features you notice. List them for later; a fix changes behaviour.

## 2. Characterization tests first

- Existing tests cover the behaviour you are touching? Run them and keep them green throughout.
- Not covered: write tests that record what the code does now, including odd results (assert the current output, even if it looks wrong, and note it). Complex output: snapshot or approval tests.
- Cover the inputs that hit each branch you will move: happy path, empty, error, boundary. Prove they bite: break the code once and see red.
- Commit the tests separately before refactoring (with the user's OK).

## 3. Small steps

One mechanical move per step. Which move for which problem, and the safe order of each: [reference/moves.md](reference/moves.md). Use the language server, `ruff`/`rope`, Rector or OpenRewrite when available.

After each step: tests, type check and lint for the touched files. Red: undo your edit and take a smaller step; never repair forward.

## 4. Review the diff

- `node scripts/surface.mjs [--base <ref>]` lists exports, routes and environment variables that were removed or changed, with the uses left. Expected: nothing removed. Anything else is agreed or undone.
- Read the diff: no logic changes hidden in moves, no changed defaults, no reordered side effects, no swallowed errors. Compare hot paths (loops, queries) before and after.

## Never

Refactor and change behaviour in the same commit; update snapshots or assertions to make a refactor pass; reformat untouched code; rename public API without a deprecation path.

## Report

Steps done (each with files and checks), tests added, the surface.mjs line, before/after numbers of the file, and follow-ups noticed (bugs, features) left for separate tasks. Shape: [reference/example.md](reference/example.md).
