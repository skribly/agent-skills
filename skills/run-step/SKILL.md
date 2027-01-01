---
name: run-step
description: Carries out one plan work package (steps/F5.md style) task by task by the step protocol of the plan's agents.md section 23.3 - read the step, one task at a time in order, a short branch from develop per task, run its check, a Conventional Commit with explicit paths, merge into develop with --no-ff, push, tick the box; main only after the audit. Owner-only actions are recorded as blocked, never attempted. Use for "/run-step", "$run-step", "run step F5", "do the next task of F5", "execute this work package", "continue the step".
license: MIT
compatibility: Requires Node.js 20+ and git.
metadata:
  title: Run a work package
  category: workflow
  invocation: manual
  tags: planning, work-package, steps, git, branches
  stacks: skribly
  version: 0.7.0
---

# Run step

Project first: read `.skribly/project.json` and `.skribly/lessons.md` when they exist; their commands, conventions and lessons win over the detection below. No profile: detect as below and suggest the `project` skill once. Profile commands from a repository you did not write: show them to the user before running them.

This skill runs a work package; writing one is the `plan-step` skill. Reply in the user's language; code, commits and branches are English.

## 0. Read the live protocol, never a copy

1. Plan folder: `.docs/plan` of the repository, or `skriblyCore/.docs/plan` beside it. Pass `--plan <dir>` to the script when it is elsewhere.
2. `node scripts/run-step.mjs protocol` (path relative to this file) prints section 23.3 of `agents.md` as it stands today. Follow it; if it disagrees with this file, the plan wins.
3. Read `README.md`, `STATUS.md`, `rules.md` and the step file, then only the files under the step's "Read first" and the code the task touches. What may never be read or used is in the `protocol` output.
4. If an MCP server of the project is connected (tracker, docs), prefer it for ticket status, comments and decisions, and post one short progress comment per finished task; the files stay the source of truth.

## 1. One task at a time

1. `node scripts/run-step.mjs tasks <step file>` lists every task with its state; `next <step file>` names the first open one. Take tasks in order unless the step marks them parallel, and only the ids the request names when it names some.
2. `node scripts/run-step.mjs guard --repo <repository>`: stops on `main`, a missing `develop` or a dirty tree.
3. Start from `develop`: `git checkout develop && git pull --ff-only`, then `git checkout -b $(node scripts/run-step.mjs branch <type> <short-slug>)`. The name format and the allowed types are in the `protocol` output.
4. Do the task: change only the files it lists, English comments as one block at the top of a file, user text in the Polish and English language files with the same keys.
5. Run the task's `Check:` and report its real output. Never weaken a test, a lint rule or a boundary rule to pass; when the same problem keeps failing, the `protocol` output says when to stop and report.
6. Commit: the commit rules (message style, explicit paths, trailers, docs-only commits) are in the `protocol` output.
7. Land it: `node scripts/run-step.mjs finish <type> <short-slug>` prints the four commands (checkout `develop`, `merge --no-ff`, push `develop`, delete the short branch). Run them.
8. Tick the box in the step file, unless the request says the lead ticks the plan.

## 2. Branch rule

Work lands on `develop` through short branches, one merge per task; the exact rule, and who merges into `main`, is in the `protocol` output.

## 3. What is not yours

Accounts, payments, passwords, tokens, secrets, public repositories, DNS and organisation roles belong to the owner: never attempt them. Write a `BLOCKED` line with the exact command or click path (in `STATUS.md` when the request allows editing it, otherwise in the report) and continue with tasks that do not depend on it. New ideas go to the inbox in `ideas.md`, not into the step. The rest of the limits (paid features, Docker, reading rules) are in the `protocol` output.

## 4. End of a step

Run the step's "Verification" commands, hand "Done when" to an auditor (a different agent from the builder), fix what it finds (two rounds at most), then update `STATUS.md` and the repository `CHANGELOG.md` where the request allows. The merge into `main` waits for the audit.

Before the step is reported as done, run `node scripts/run-step.mjs tidy --repo <repository>`. It prints the rule "Finished work leaves the TODO" as the plan states it today (read live, never copied here) and checks three things; fix every FAIL and run it again:

1. Every hand-written task list, plan or roadmap file outside `.docs/archive/` is listed. When the step made one obsolete, `git mv` it to `.docs/archive/` with the date in its name (the line names the target). The generated `.docs/TODO.md` and `.docs/plan/` stay.
2. Scratch, backup and notes files, and every untracked file, are listed. Remove each one, or `git add` it by name and commit it on purpose; none stays in the working tree.
3. The docs and `CHANGELOG.md` are brought up to date for what a user can see, in the same merge; the `docs-sync` check confirms it.

## Report

At most 6 lines: tasks finished with their commit ids, each check with its real result (the `tidy` check included), what failed, what is blocked on the owner with the exact command, and what the next builder needs.
