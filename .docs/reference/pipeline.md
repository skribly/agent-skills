# The pipeline

One path from an idea to a merged branch, and the guardrails along it. Every step is a skill; each one reads the project profile (`.skribly/project.json`) and the lessons (`.skribly/lessons.md`) first, writes its working files under `.tasks/` and `.skribly/tasks/` (kept out of git), and waits for the person at the points marked **OK**.

```
plan -> spec -> task -> verify -> e2e-check -> improve -> commit -> merge
         \_ review · gate-convention · blast-radius · security-audit · vet-dependency · prove-tests · design-review · deslop _/
```

Small work skips the early steps: a one-file fix starts at `task`, a task that fits in one sitting needs no `plan`, and a task the `task` skill can describe in five lines needs no `spec`.

## Steps

| Step        | Skill                                          | Writes                                       | Hands to                  | Waits for                             |
| ----------- | ---------------------------------------------- | -------------------------------------------- | ------------------------- | ------------------------------------- |
| 1 plan      | [`plan`](../../skills/plan/SKILL.md)           | `.tasks/plans/<slug>.md`                     | `spec` or `task` per task | **OK** on the plan                    |
| 2 spec      | [`spec`](../../skills/spec/SKILL.md)           | `.tasks/specs/SPEC-<slug>.md`                | `task <slug> go`          | **OK**, then `Status: approved`       |
| 3 task      | [`task`](../../skills/task/SKILL.md)           | branch, code in phases, STATE.md of the task | the checks below          | **OK** before the branch              |
| 4 verify    | [`verify`](../../skills/verify/SKILL.md)       | nothing; a pass or fail per step             | `e2e-check` for UI        | -                                     |
| 5 e2e-check | [`e2e-check`](../../skills/e2e-check/SKILL.md) | screenshots under the test output folder     | `improve`                 | **OK** to spend tokens on screenshots |
| 6 improve   | [`improve`](../../skills/improve/SKILL.md)     | one small fix per note                       | `commit`                  | the person's next note                |
| 7 commit    | [`commit`](../../skills/commit/SKILL.md)       | a local commit, no trailers                  | `merge`                   | **OK** on the message and files       |
| 8 merge     | [`merge`](../../skills/merge/SKILL.md)         | the merge into `develop`, a push             | -                         | **OK** before the push and cleanup    |

The conventions of the two planning folders are written into the project by the `project` skill (`tasks-folders.mjs`): `.tasks/plans/README.md` and `.tasks/specs/README.md`, with the naming, what each file holds, how a plan links its specs, and the life cycle `draft -> approved -> done -> archived`.

## Guardrails

The guardrails are read-only reviews. Each reports findings first, with `file:line` and a fix, and changes code only when the person accepts a finding.

| Guardrail         | Asks                                                                | Called from                                                                         |
| ----------------- | ------------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| `review`          | does the change do what it claims, for every input?                 | `task` before each commit; `review pr` for the whole branch before `merge`          |
| `gate-convention` | does it follow what the project wrote in AGENTS.md and the profile? | after each phase of a `spec`; `task` before a commit; `review pr`                   |
| `blast-radius`    | what outside the diff relies on what changed?                       | `task` when an export, route, schema, config or shared module changes; `review pr`  |
| `security-audit`  | secrets, injection, authorization, vulnerable dependencies?         | `task` when auth, input handling or dependencies change; `deps-update`; `review pr` |
| `vet-dependency`  | does the new package exist, and is it safe to add?                  | `task` before a new package is installed; `security-audit` when a branch added one  |
| `prove-tests`     | do the new tests go red without the change?                         | `task` when the change adds tests; `review pr`                                      |
| `design-review`   | does a page pass the project's design checklist?                    | `task` for a visible UI change; `review pr` when the branch changes UI              |
| `deslop`          | machine-written noise in the added lines?                           | `task` before a commit; `review pr`                                                 |

`review pr` is the one place where every guardrail runs on the same diff: the whole branch against `develop`, written as a draft review that is posted only after approval ([pr-mode.md](../../skills/review/reference/pr-mode.md)).

## What feeds every step

- `project`: the profile (commands, base branch, commit style) and the work folders.
- `learn`: lessons with a scope (`[All]`, `[CI]`, `[<module>]`); `lessons.mjs for-diff` hands each step only the lessons for the files it changes.
- `guide-tests`: what deserves a test and at which level, used by `task`, `spec` and `test-loop`.
- `writing`: the style of every text for people (commit bodies, pull request text, reports); `check.mjs` flags the words to avoid.
- `handoff`: `STATE.md`, so any agent can resume at any step after `/clear` or a usage limit.
