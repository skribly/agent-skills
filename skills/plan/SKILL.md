---
name: plan
description: Turns a large or vague initiative (an epic, a new module, a migration) into a plan file .tasks/plans/SLUG.md with the goal, what is out of scope, the risks, and an ordered list of small tasks, each with what it delivers and how it is checked, so every task can then run through the task skill on its own. Small tasks skip this. Use for "/plan", "$plan", "plan this feature", "break this epic down", "how do we approach X".
license: MIT
compatibility: Requires git.
metadata:
  title: Plan a large initiative
  category: workflow
  tags: plan, epic, decomposition
  version: 0.4.0
---

# Plan

Project first: read `.skribly/project.json` and `.skribly/lessons.md` when they exist; their commands, conventions and lessons win over guesses. No profile: suggest the `project` skill once.

## When

Use it when one task would take more than a day or touch several areas. A task that fits in one sitting goes straight to the `task` skill.

## Steps

1. Read only what the goal needs: the README, `.docs/`, the modules the goal names (grep first, open few files).
2. Ask at most three questions, and only the ones whose answer changes the plan.
3. Write `.tasks/plans/<slug>.md` (kept out of git like all of `.tasks/`). No `.tasks/plans/README.md` yet: copy [templates/plans-README.md](templates/plans-README.md) there first; it holds the naming and the life cycle.

```
# <goal in one line>
Status: draft
Why: <the problem it solves>
Out of scope: <what this plan will not do>
Risks: <what could break, with the fallback>
## Tasks
1. <slug> - <what it delivers> - check: <command or observable result>
   Spec: .tasks/specs/SPEC-<slug>.md (when the task has one)
2. ...
Done when: <the outcome a person can see>
```

4. Order tasks so each one leaves the project working; a task that cannot be checked is split until it can.
5. Show the plan and wait for the user's OK, then set `Status: approved`. A task that needs more than a few lines of thought goes to the `spec` skill (`/spec <plan slug> 1`), which writes `.tasks/specs/SPEC-<task slug>.md` linked back to this plan; a small one goes straight to the `task` skill (`/task <slug>`).
6. Status `done` when every task is done and checked, `archived` when it is kept only for the record (the person decides both).

## Rules

- No code in this skill. No estimates unless asked (the `estimate` skill does those).
- Name files and modules that exist; mark guesses with `(?)`.
- Keep the plan under 80 lines; detail belongs in each task's own spec.
