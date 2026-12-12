---
name: report
description: Writes a report of what was delivered for a task or feature, for the person who asked for it - each requirement of the spec or issue mapped to where it is in the code, how it was checked (the command or test and its result), what is not done and why, and the risks left. Built from the actual diff and checks, never from the plan alone. Use for "/report", "$report", "write a delivery report", "what did we deliver", "summary for the PM".
license: MIT
compatibility: Requires git and Node.js 20+ for scripts/report.mjs.
metadata:
  title: Implementation report
  category: docs
  tags: report, delivery, evidence
  version: 0.4.0
---

# Report

Project first: read `.skribly/project.json` and `.skribly/lessons.md` when they exist; their commands, conventions and lessons win over guesses. No profile: suggest the `project` skill once.

## Sources

The task's `SPEC.md` or `TASK.md` in `.tasks/<id>/` or the Agent's `.skribly/tasks/<id>/` (or the issue text), the branch diff (`git diff <base>...HEAD --stat`, then the hunks you cite), and the results of the checks you ran. If a check was not run, say so; do not claim it.

## Shape

```
# <task id>: <title>
## Delivered
| Requirement | Where | Checked by | Result |
| <from the spec> | src/cart.ts:40 | test cart.spec.ts "applies discount" | pass |
## Not delivered
- <requirement> - <why, and what it needs>
## Risks and follow-ups
- <risk> - <who or what it affects>
## How to try it
<two or three steps a person can follow>
```

Start from `node scripts/report.mjs draft <id> --base <base>`: the shape with one row per acceptance criterion and the changed files to cite; fill every `?` (`--write` saves it). Write it in the language of the person who asked (the `writing` skill holds the style). Keep it to one screen. Save it as `REPORT.md` in that task folder; paste it into a tracker or a pull request only after the user's OK (the `tracker-write` skill).
