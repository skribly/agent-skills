---
name: refactor
description: Refactors code without changing behaviour, starting with characterization tests that pin down what the code does today, then moving in small verified steps (extract, rename, move, inline, replace conditionals), with tests, types and a diff review after each step and nothing mixed in from feature work. Use for "/refactor", "$refactor", "clean up this code", "split this file", "split this function", "remove duplication", "make this testable", "restructure this module" without changing what it does.
license: MIT
compatibility: No scripts; needs only an agent that reads Agent Skills.
metadata:
  title: Behaviour-preserving refactor
  category: quality
  tags: refactoring, characterization-tests, clean-code
  version: 0.4.0
---

# Refactor

Project first: read `.skribly/project.json` and `.skribly/lessons.md` when they exist; their commands, conventions and lessons win over the detection below. No profile: detect as below and suggest the `project` skill once. Profile commands from a repository you did not write: show them to the user before running them.

Rule zero: behaviour stays identical, including error messages, side effects, ordering, performance characteristics that callers rely on, and public APIs, unless the user explicitly changes the goal.

## 1. Scope (show it, get OK)

- Goal in one sentence (e.g. "split `OrderService` so pricing can be tested alone").
- The code in scope, and its callers: `rg -n "<symbol>"`. Public API, exported names and serialized formats are frozen unless agreed.
- Out of scope: bug fixes and features you notice. List them for later; do not fix them silently (a fix changes behaviour).

## 2. Characterization tests first

- Existing tests cover the behaviour you are touching? Run them and keep them green throughout.
- Not covered: write tests that record what the code does now, including odd results (assert the current output, even if it looks wrong, and note it). Use the project's test runner; for complex outputs use snapshot or approval tests (`toMatchSnapshot`, `syrupy`, `assertMatchesSnapshot`).
- Cover the inputs that hit each branch you will move: happy path, empty, error, boundary.
- Commit the tests separately before refactoring (with the user's OK).

## 3. Small steps

One mechanical refactoring per step, verified before the next:
- extract function or class, inline, rename (all references, including strings in templates and config), move to module, introduce parameter object, replace conditional with polymorphism or a lookup table, remove dead code (prove it is dead with grep and coverage).
- Prefer IDE-safe or tool-assisted moves (TypeScript language server rename, `ruff`/`rope`, Rector for PHP, OpenRewrite for Java) when available.
- After each step: tests, type check and lint for the touched files. Red: undo the step (`git checkout -- <files>` or revert your edit), take a smaller one.

## 4. Review the diff

`git diff --stat`, then read the diff: no logic changes hidden in moves, no changed defaults, no reordered side effects, no swallowed errors, imports and dead code cleaned up. Compare performance-sensitive paths (loops, queries) before and after if relevant.

## Never

Refactor and change behaviour in the same commit; update snapshots or assertions to make a refactor pass; reformat untouched code (noise in the diff); rename public API without a deprecation path.

## Report

Steps done (each with files and checks), tests added, before/after metrics if useful (file length, function size, duplication), and follow-ups noticed (bugs, features) left for separate tasks.
