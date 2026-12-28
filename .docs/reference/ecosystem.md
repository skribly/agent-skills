# How the skills connect

The skills are one system, not 38 separate prompts. They share two files in the project, hand work to each other in
a fixed order, and end where the Skribly apps pick the result up: a comment on the Tracker issue and the
`skills.task.completed` event of [`@skribly/core`](https://docs.skribly.pl/). Every part also works without
Skribly: with another tracker, or with no tracker at all.

## The shared project files

| File                    | Written by                                                                                 | Read by                                  | Holds                                                                                                                                         |
| ----------------------- | ------------------------------------------------------------------------------------------ | ---------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| `.skribly/project.json` | [`project`](../../skills/project/SKILL.md), `agent-skills install --scope project`, people | every skill, first                       | stack, package manager, install/dev/build/test/lint/typecheck/format commands, commit style and language, base branch, notes, Tracker project |
| `.skribly/lessons.md`   | [`learn`](../../skills/learn/SKILL.md), after the user agrees                              | every skill, first                       | dated one-line lessons: commands that work, conventions, pitfalls                                                                             |
| `.skribly/tasks/<id>/`  | [`task`](../../skills/task/SKILL.md), [`handoff`](../../skills/handoff/SKILL.md)           | task, handoff, test-loop, review, commit | `TASK.md`, `SPEC.md`, `STATE.md`, `COMMENT.md` of one task (kept out of git); a task begun by 0.6 or older stays in `.tasks/<id>/`            |
| `.tasks/workflow.md`    | task (first run)                                                                           | task, commit, test-loop                  | branch and commit patterns of the person working; wins over the profile where both set a value                                                |

`.skribly/project.json` follows the core schema [`schema/project.schema.json`](../../schema/project.schema.json), so
the Skribly apps and agent-skills read the same file. The detector refreshes only what it detected itself: a value
changed, added or deleted by hand stays as the person left it. Commit both `.skribly/` files with the project.

## The flow of one task

```mermaid
flowchart LR
  I[Tracker issue] --> T[task]
  T --> P[project]
  P --> T
  T --> TL[test-loop]
  TL --> R[review]
  R --> C[commit]
  C --> CM[Tracker comment]
  CM --> E[skills.task.completed]
  TL -. lesson .-> L[learn]
  R -. lesson .-> L
  T -. lesson .-> L
  L -. read first .-> T
```

1. **Tracker issue.** Work starts as an issue in Skribly Tracker (or Redmine, Jira, GitHub, GitLab, Linear).
   `/task SHOP-42` fetches it into `.skribly/tasks/SHOP-42/TASK.md` with `tasks fetch`.
2. **[task](../../skills/task/SKILL.md)** reads the profile, the lessons and `.tasks/workflow.md`. With no profile it runs
   **[project](../../skills/project/SKILL.md)** first, which detects the commands and conventions and asks the user to
   confirm them. Then task analyses, waits for approval, branches and implements in stages with `STATE.md`.
3. **[test-loop](../../skills/test-loop/SKILL.md)** runs the profile's `lint`, `typecheck` and `test` commands for the
   changed files only, and fixes failures in at most three attempts.
4. **[review](../../skills/review/SKILL.md)** reads the diff against the profile's base branch and the task's acceptance
   criteria and reports findings first.
5. **[commit](../../skills/commit/SKILL.md)** writes the message in the profile's commit style and language and commits
   after the user's OK, never with AI trailers.
6. **Tracker comment.** When the user sets the task to `done`, task drafts the `COMMENT.md` of the task and posts it with
   `tasks comment-draft <id> --post --yes` only after approval.
7. **skills.task.completed.** `tasks event <id>` prints the core event as CloudEvents JSON, built from `STATE.md`
   (`taskId`, `skill`, `issueKey`, `outcome`, `projectId` from the profile's Tracker key, `summary`). A host such as
   Skribly Agent sends it to the other apps; the skill itself sends nothing.

## Plan work packages

For a plan with work packages, the chain is **plan-step** (writes or extends a package in the plan's shape), then
**run-step** (carries out its tasks one at a time on short branches), with **docs-sync** and **design-review** checking
the result, **standard** checking the repository against the standard and **release** walking the train checklist; **adr** records the decisions that come up on the way. Each of
them reads the plan live and prints what it found, so none of them holds a copy of a plan rule.

In an app made from the Skribly app template, **slice** derives a new slice or module from the app's own reference
module and **seed** writes the module's demo seed from the reference seed; both read the app's files when they run,
so a change to the template reaches them without a new version of the skills.

## Self-improvement

At the end of **task**, **test-loop**, **review** and **debug** the agent asks whether something it confirmed is worth
keeping: a command that works, a convention, a pitfall. Only after the user agrees, **[learn](../../skills/learn/SKILL.md)**
appends one dated line with its source skill to `.skribly/lessons.md`. Every skill reads that file before it starts,
so the next run on the same project begins with what the last one found out. The script refuses lines that look like
secrets, multi-line text and duplicates. A lesson that replaces a command can be moved into the profile by hand,
where detection never overwrites it.

## Which skill comes next

| Skill                                                                                                                                                                                            | Hands over to                                                                                                                                            |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [project](../../skills/project/SKILL.md)                                                                                                                                                         | the skill that asked for the profile, usually task                                                                                                       |
| [task](../../skills/task/SKILL.md)                                                                                                                                                               | test-loop for checks, review before the commit, commit, then the Tracker comment and the event; orchestrate for large work; estimate for `<id> estimate` |
| [handoff](../../skills/handoff/SKILL.md)                                                                                                                                                         | task, in the same or another agent                                                                                                                       |
| [orchestrate](../../skills/orchestrate/SKILL.md)                                                                                                                                                 | test-loop and review on the merged result                                                                                                                |
| [estimate](../../skills/estimate/SKILL.md)                                                                                                                                                       | task, once the estimate is accepted                                                                                                                      |
| [debug](../../skills/debug/SKILL.md)                                                                                                                                                             | test-loop to prove the fix, then commit; learn for the pitfall                                                                                           |
| [refactor](../../skills/refactor/SKILL.md)                                                                                                                                                       | test-loop after each step, review, commit                                                                                                                |
| [test-loop](../../skills/test-loop/SKILL.md)                                                                                                                                                     | review; debug when a failure needs a root cause; learn                                                                                                   |
| [backend-tests](../../skills/backend-tests/SKILL.md), [api-tests](../../skills/api-tests/SKILL.md), [e2e-tests](../../skills/e2e-tests/SKILL.md), [load-test](../../skills/load-test/SKILL.md)   | test-loop to run them with the change                                                                                                                    |
| [review](../../skills/review/SKILL.md)                                                                                                                                                           | commit when ready; security-audit for a deeper pass; learn                                                                                               |
| [commit](../../skills/commit/SKILL.md)                                                                                                                                                           | task close (Tracker comment and event), release-notes later                                                                                              |
| [db-migrations](../../skills/db-migrations/SKILL.md), [i18n](../../skills/i18n/SKILL.md)                                                                                                         | test-loop, review                                                                                                                                        |
| [browser-check](../../skills/browser-check/SKILL.md), [wcag-audit](../../skills/wcag-audit/SKILL.md), [pagespeed](../../skills/pagespeed/SKILL.md), [seo-audit](../../skills/seo-audit/SKILL.md) | task with the findings as stages, then test-loop                                                                                                         |
| [perf-backend](../../skills/perf-backend/SKILL.md), [security-audit](../../skills/security-audit/SKILL.md)                                                                                       | task or debug for the fixes                                                                                                                              |
| [docker](../../skills/docker/SKILL.md), [ci-setup](../../skills/ci-setup/SKILL.md), [deps-update](../../skills/deps-update/SKILL.md)                                                             | test-loop, commit; project when the stack changed                                                                                                        |
| [adr](../../skills/adr/SKILL.md)                                                                                                                                                                 | review, for the decision before the code that depends on it; supersedes an accepted ADR with a link, never edits it                                      |
| [plan-step](../../skills/plan-step/SKILL.md)                                                                                                                                                     | run-step, once the work package has the plan's 23.6 shape                                                                                                |
| [run-step](../../skills/run-step/SKILL.md)                                                                                                                                                       | docs-sync and design-review where the step needs them, then the audit of the step; release when a train closes                                           |
| [docs-sync](../../skills/docs-sync/SKILL.md), [design-review](../../skills/design-review/SKILL.md)                                                                                               | the fixes they list, as small commits, then review                                                                                                       |
| [standard](../../skills/standard/SKILL.md)                                                                                                                                                       | the fixes it lists, as small commits on a short branch, then review; the owner or core's `sync-tools` for tools that are missing or out of date          |
| [slice](../../skills/slice/SKILL.md)                                                                                                                                                             | seed for the module it derived, then test-loop and review; adr before a dependency swap                                                                  |
| [seed](../../skills/seed/SKILL.md)                                                                                                                                                               | test-loop (the seed test), then review                                                                                                                   |
| [release](../../skills/release/SKILL.md)                                                                                                                                                         | the train script and the owner, which tag and publish; release-notes for the train note                                                                  |
| [project-docs](../../skills/project-docs/SKILL.md)                                                                                                                                               | learn, for lessons stable enough to become rules                                                                                                         |
| [release-notes](../../skills/release-notes/SKILL.md)                                                                                                                                             | the release                                                                                                                                              |
| [token-saver](../../skills/token-saver/SKILL.md)                                                                                                                                                 | handoff before `/clear`                                                                                                                                  |
| [learn](../../skills/learn/SKILL.md)                                                                                                                                                             | every skill, through `.skribly/lessons.md`                                                                                                               |
