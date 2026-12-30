---
name: plan
description: Turns a large or vague initiative (an epic, a new module, a migration) into a plan file .tasks/plans/SLUG.md with the goal, what is out of scope, the risks, and an ordered list of small tasks, each with what it delivers and how it is checked, so every task can then run through the task skill on its own. Small tasks skip this. Use for "/plan", "$plan", "plan this feature", "break this epic down", "how do we approach X".
license: MIT
compatibility: Requires Node.js 20+ for the plan script.
metadata:
  title: Plan a large initiative
  category: workflow
  tags: plan, epic, decomposition
  version: 0.6.0
---

# Plan

Project first: read `.skribly/project.json` and `.skribly/lessons.md` when they exist; their commands, conventions and lessons win over guesses. No profile: suggest the `project` skill once.

## When

One task would take more than a day or touch several areas. A task that fits in one sitting goes straight to the `task` skill; one unclear task goes to `spec`.

## Steps

1. Read only what the goal needs: the README, `.docs/`, the modules the goal names (grep first, open few files).
2. Ask at most three questions, and only the ones whose answer changes the plan.
3. `node scripts/plan.mjs new <slug> --title "<goal>"` writes `.tasks/plans/<slug>.md` (and the folder's README when missing). Fill it:

```
# <goal in one line>
Status: draft
Why: <the problem it solves>
Out of scope: <what this plan will not do>
Risks: <what could break, with the fallback>
## Tasks
1. <slug> - <what it delivers> - check: <command or observable result>
2. <slug> - <what it delivers> - check: <...>
   After: 1
   Spec: .tasks/specs/SPEC-<slug>.md (when the task has one)
Done when: <the outcome a person can see>
```

4. Cut it so each task leaves the project working and shows something; the riskiest unknown comes first. How to slice, with a good and a bad cut: [reference/slicing.md](reference/slicing.md).
5. `node scripts/plan.mjs check <slug>` until it prints `ok`; `order <slug>` shows which tasks can run side by side (for `orchestrate`).
6. Show the plan and wait for the user's OK, then set `Status: approved`. A task that needs thought goes to `/spec <plan slug> 1`, a small one to `/task <slug>`; `node scripts/plan.mjs next <slug>` names it. Finished: add `Done: <commit>` under it.
7. Status `done` when every task is done and checked, `archived` when kept for the record (the person decides both).

## Rules

- No code in this skill. No estimates unless asked (the `estimate` skill).
- Name files and modules that exist; mark guesses with `(?)`. Under 80 lines; detail belongs in each spec.
