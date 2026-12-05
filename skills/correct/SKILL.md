---
name: correct
description: Turns a mistake that agents keep making in this project into something that stops it for good - a type that makes the wrong call impossible, a lint rule, a test, a check script or a clearer name, instead of one more line of advice. Explains the mistake, proposes the guard, and adds it only after the user agrees. Run only on request. Use for "/correct", "$correct", "agents keep doing X", "make this impossible to get wrong".
license: MIT
compatibility: Requires git.
metadata:
  title: Guard against a repeated mistake
  category: quality
  tags: lint, types, tests, lessons
  version: 0.4.0
---

# Correct

Project first: read `.skribly/project.json` and `.skribly/lessons.md` when they exist; their commands, conventions and lessons win over guesses. No profile: suggest the `project` skill once.

## Steps

1. Describe the mistake in one sentence with two real examples (`file:line` or commit) where it happened.
2. Pick the strongest guard that fits, in this order: a type or API shape that makes it impossible; a lint rule (the project's linter, a custom rule if needed); a test that fails on it; a small check script wired into the project's `check` command; a better name or folder layout. A line in `.skribly/lessons.md` is the last resort.
3. Show the guard and a sample of the error it gives on one of the examples. Wait for "ok".
4. Add it, make the existing code pass, and run the project's checks.
5. If a lesson in `.skribly/lessons.md` covered this mistake, propose removing it now that a guard exists.
