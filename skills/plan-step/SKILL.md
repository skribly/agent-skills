---
name: plan-step
description: Writes or expands a plan work package (steps/F5.md style) in the exact shape of the plan's agents.md section 23.6 - the headings in order, tasks with Files, Do and Check, Owner actions, Verification, Done when, Risks and fallbacks - and keeps task ids and section-number references stable so later waves are expanded in one consistent shape. It writes a plan; it does not run a step. Use for "/plan-step", "$plan-step", "write the work package for F9", "expand wave W3 into tasks", "add a task to F5", "plan this step".
license: MIT
compatibility: Requires Node.js 20+.
metadata:
  title: Plan a work package
  category: workflow
  tags: planning, work-package, steps, roadmap
  stacks: skribly
  version: 0.7.0
---

# Plan step

Project first: read `.skribly/project.json` and `.skribly/lessons.md` when they exist; their commands, conventions and lessons win over the detection below. No profile: detect as below and suggest the `project` skill once. Profile commands from a repository you did not write: show them to the user before running them.

This skill writes a work package; running one is the `run-step` skill. Reply in the user's language; write the file in English.

## 0. Read the live conventions, never a copy

1. Plan folder: `.docs/plan` of the repository, or `skriblyCore/.docs/plan` beside it. Pass `--plan <dir>` to the script when it is elsewhere.
2. Read section 23.6 of `agents.md` (the template and the rule "a task is small enough when one agent can finish it in one sitting and its check is a command") and 23.3 for the protocol builders follow.
3. Read one existing `steps/F<n>.md` as the example of tone and size, preferably one with the same track, and the roadmap entry of the step (`roadmap.md`) for its needs and scope.
4. If an MCP server of the project is connected (docs, tracker), prefer it to look up decisions, tickets and owners; the files stay the source of truth.

## 1. Scaffold

New file: `node scripts/plan-step.mjs template <id> "<name>" --out <plan>/steps/<id>.md` (path relative to this file). It prints the headings read from 23.6, in order, with `[[fill]]` placeholders, and refuses to overwrite a file. Expanding a wave brief uses ids `W3-A`, `W3-B`.
An existing file is edited, never regenerated.

## 2. Write it

| Part | Content |
|---|---|
| Header line | `Status: todo. Track: ... Needs: ... Repositories: ... Decisions used: ...` (decision ids that exist in `decisions.md`) |
| Goal | what exists when the step is done, 3 to 6 sentences |
| Out of scope | what a reader might assume and must not do, with the step that owns it |
| Read first | plan sections by number and file paths; only what the tasks need |
| Tasks | `- [ ] <id>-T01 [plan\|build\|review\|mech] **Title.**`, then indented `Files:`, `Do:`, `Check:` |
| Owner actions | exact commands or click paths; `None.` when none |
| Verification | commands and expected results for the whole step |
| Done when | a checklist a reviewer can tick |
| Risks and fallbacks | what may go wrong and what to do |

- Give paths, names and examples; the model that runs the task fills no gaps. One task, one sitting, one commit, one check with a clear pass or fail.
- Model tags: `plan` once by the strongest model, `build` for code, `review` for an audit by a different agent, `mech` for scripted work.
- Secrets, accounts, payments, DNS and public repositories are Owner actions, never tasks.

## 3. Keep ids stable

- A task id (`F15-T09`) is never reused or renumbered. A dropped task stays in the file, ticked, with its title starting `Dropped:`, so `add-task` still counts its number and the highest id is never handed out twice. Add a task with `node scripts/plan-step.mjs add-task <file> <model> "<title>"`: it takes the next free number and inserts before Owner actions.
- References to sections (`architecture.md` 7.2.4, `agents.md` 23.3) and decisions (`D32`) are copied as they are; check that the target still exists and never rewrite another file's numbers. List a file's ids with `node scripts/plan-step.mjs ids <file>`.

## 4. Check

1. `node scripts/plan-step.mjs check <file>` (headings in order, header line, unique ids with the right prefix, a `Check:` on each task, no `[[fill]]` left).
2. In the plan's repository: `node .tools/plan-check.mjs` (links, decision ids, step ids in the roadmap, headings). Fix what it names in your file only; never loosen either checker.
3. Do not tick boxes in other files or commit unless asked.

## Report

At most 4 lines: the file, the task ids with their models, what needs the owner, and the check results.
