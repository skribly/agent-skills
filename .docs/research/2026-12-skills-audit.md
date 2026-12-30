# The 60 skills, audited one by one

A research note, written on **2026-12-30** against `develop` at 794e4b7 (version 0.6.0 and its unreleased entries). The
question: which skills are a tool, and which are a page of general advice? The numbers come from the files of that
commit; the verdicts are ours. The survey of the field a month earlier is
[2026-11-skills-survey.md](2026-11-skills-survey.md).

## 1. In short

- **Solid (27)**: a clear trigger, steps that end, an output, and where it helps a script. Left alone.
- **Uneven (11)**: one part is strong and the next step is missing.
- **Thin (12)**: mostly advice a capable model already follows.
- **Narrow (10)**: good, and tied to the plan, the template or the repositories of Skribly.
- Every one of the 60 has a trigger with examples and `evals/evals.json`; the router sends every prompt to the right
  skill. 16 have no script of their own and 39 no `reference/` folder. Hardly any showed a finished example with
  the real output of its script. That was the largest gap.
- **Rebuilt: 15** (all uneven or thin skills on the way from a plan to production). **New: 5**, each for a stage no
  skill covered: `api-design`, `data-modeling`, `observability`, `incident`, `prompt-evals`. None was removed or merged:
  `skills.json` is a contract, and the pairs that look alike do different work. The table "Which skill, when two look
  alike" in the [catalog](../reference/skills.md#which-skill-when-two-look-alike) now says which.

## 2. Skill by skill

Lines: of `SKILL.md`. Scripts: its own, without the shared copies. Refs: files in `reference/`. All three before the
rebuild; today's sizes are in [tokens.md](../reference/tokens.md).

| Skill                | Lines | Scripts | Refs | Verdict | What was missing                                                                | Now                                                             |
| -------------------- | ----: | ------: | ---: | ------- | ------------------------------------------------------------------------------- | --------------------------------------------------------------- |
| `adr`                |    63 |       1 |    - | solid   | one script does numbering, index and supersede                                  | -                                                               |
| `agent-config-audit` |    41 |       1 |    1 | solid   | nothing that matters                                                            | -                                                               |
| `api-tests`          |    51 |       1 |    1 | thin    | named the tools, not the cases; nothing said what is untested                   | rebuilt                                                         |
| `backend-tests`      |    48 |       1 |    1 | thin    | good recipes per stack; nothing on doubles or on tests that prove nothing       | rebuilt                                                         |
| `blast-radius`       |    32 |       - |    - | thin    | asked for a list of what changed and left the reader to grep                    | rebuilt                                                         |
| `browser-check`      |    36 |       1 |    - | solid   | small on purpose; the only script here without a test of its own                | later: a test for shot.mjs                                      |
| `ci-setup`           |    48 |       1 |    2 | uneven  | strong linter and templates; nothing for a slow or randomly red pipeline        | rebuilt                                                         |
| `commit`             |    55 |       1 |    1 | solid   | nothing that matters                                                            | -                                                               |
| `correct`            |    23 |       - |    - | thin    | 23 lines, no example of a mistake turned into a rule                            | later: examples per kind of check                               |
| `db-migrations`      |    49 |       1 |    1 | uneven  | good rules; the linter missed four locks, no table of what locks what           | rebuilt                                                         |
| `debug`              |    52 |       1 |    - | thin    | general advice around one script; nothing for flaky failures or stack traces    | rebuilt                                                         |
| `deps-update`        |    51 |       2 |    - | solid   | nothing that matters                                                            | -                                                               |
| `design-review`      |    42 |       1 |    - | narrow  | reads the plan of the Skribly sites; of no use elsewhere                        | later: say so, or a general checklist                           |
| `deslop`             |    30 |       - |    - | thin    | overlaps `review` leftovers; no script                                          | cross-linked; diff-map now finds the mechanical part            |
| `docker`             |    43 |       1 |    - | uneven  | strong linter, no working file to start from and nothing when it does not start | rebuilt                                                         |
| `docs-sync`          |    48 |       1 |    - | narrow  | rule of the Skribly repositories                                                | -                                                               |
| `e2e-check`          |    56 |       1 |    - | solid   | close to `browser-check` and `verify`                                           | cross-linked                                                    |
| `e2e-tests`          |    46 |       2 |    1 | uneven  | good on flaky tests; nothing on what belongs in a browser test                  | rebuilt                                                         |
| `estimate`           |    46 |       - |    - | thin    | no worked estimate                                                              | later: an example                                               |
| `framework-guide`    |    33 |       - |   21 | uneven  | rich rules; the version had to be read by hand from a dozen lock files          | rebuilt                                                         |
| `gate-convention`    |    49 |       1 |    - | solid   | nothing that matters                                                            | -                                                               |
| `guide-tests`        |    67 |       1 |    - | solid   | nothing that matters                                                            | -                                                               |
| `handoff`            |    46 |       - |    - | solid   | a template and a short procedure are enough                                     | -                                                               |
| `i18n`               |    43 |       1 |    - | solid   | nothing that matters                                                            | -                                                               |
| `improve`            |    29 |       1 |    - | solid   | small on purpose                                                                | -                                                               |
| `learn`              |    51 |       - |    - | solid   | nothing that matters                                                            | -                                                               |
| `load-test`          |    47 |       1 |    - | uneven  | script and template; no help with choosing the load                             | later: a reference on workload models                           |
| `merge`              |    29 |       - |    - | thin    | short, but the steps are complete and guarded                                   | -                                                               |
| `newsletter`         |    79 |       3 |    1 | narrow  | one use                                                                         | -                                                               |
| `orchestrate`        |    47 |       - |    1 | uneven  | a brief template; no check that two tasks share no file                         | `plan.mjs order` gives the waves; later: a file-ownership check |
| `pagespeed`          |    49 |       1 |    1 | solid   | nothing that matters                                                            | -                                                               |
| `perf-backend`       |    51 |       1 |    1 | uneven  | found N+1; a query plan had to be read by eye                                   | rebuilt                                                         |
| `plan-step`          |    62 |       1 |    - | narrow  | the plan format of Skribly                                                      | cross-linked with `plan`                                        |
| `plan`               |    48 |       - |    - | thin    | a format without a check, and no advice on how to cut                           | rebuilt                                                         |
| `project-docs`       |    56 |       4 |    3 | solid   | nothing that matters                                                            | -                                                               |
| `project`            |    44 |       1 |    - | solid   | nothing that matters                                                            | -                                                               |
| `prove-tests`        |    44 |       1 |    - | solid   | nothing that matters                                                            | -                                                               |
| `record-docs`        |    36 |       1 |    - | narrow  | one kind of page                                                                | -                                                               |
| `refactor`           |    49 |       - |    - | thin    | general advice, no script, no reference, no example                             | rebuilt                                                         |
| `release-notes`      |    41 |       1 |    - | solid   | nothing that matters                                                            | -                                                               |
| `release`            |    49 |       1 |    - | narrow  | the release train of Skribly                                                    | -                                                               |
| `report`             |    36 |       1 |    - | solid   | nothing that matters                                                            | -                                                               |
| `review`             |    53 |       - |    1 | uneven  | a good order and output; the same questions for a migration and a style sheet   | rebuilt                                                         |
| `run-step`           |    58 |       1 |    - | narrow  | the plan format of Skribly                                                      | -                                                               |
| `security-audit`     |    45 |       2 |    1 | uneven  | two strong scripts, then a list to grep by hand, loaded in every run            | rebuilt                                                         |
| `seed`               |    59 |       1 |    - | narrow  | Skribly app template                                                            | -                                                               |
| `seo-audit`          |    40 |       1 |    1 | solid   | nothing that matters                                                            | -                                                               |
| `slice`              |    67 |       1 |    1 | narrow  | Skribly app template                                                            | -                                                               |
| `spec`               |    58 |       1 |    - | uneven  | a good script; vague checks passed it, no finished example                      | rebuilt                                                         |
| `standard`           |    67 |       1 |    2 | narrow  | the repository standard of Skribly                                              | -                                                               |
| `task`               |    96 |      15 |    4 | solid   | the most used and the most complete; close to its budget, so left alone         | -                                                               |
| `test-loop`          |    54 |       2 |    - | solid   | nothing that matters                                                            | -                                                               |
| `token-saver`        |    47 |       - |    - | solid   | rules only, by nature                                                           | -                                                               |
| `tracker-write`      |    27 |       - |    - | thin    | short, but the steps are complete and guarded                                   | -                                                               |
| `train-skills`       |    53 |       - |    - | solid   | nothing that matters                                                            | -                                                               |
| `upgrade`            |    48 |       - |    - | thin    | no script and no worked upgrade                                                 | later: an example of one major version                          |
| `verify`             |    35 |       1 |    - | solid   | nothing that matters                                                            | -                                                               |
| `vet-dependency`     |    42 |       4 |    - | solid   | nothing that matters                                                            | -                                                               |
| `wcag-audit`         |    41 |       1 |    1 | solid   | forms are one line of the checklist                                             | later: a reference on forms                                     |
| `writing`            |    45 |       1 |    2 | solid   | nothing that matters                                                            | -                                                               |

## 3. Overlaps

| Pair                                                         | Real difference                                                            | Done                                                                    |
| ------------------------------------------------------------ | -------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| `review`, `deslop`, `gate-convention`, `blast-radius`        | bugs in the change; machine noise; written rules; users outside the change | table in the catalog; `review` runs the others in its pull request mode |
| `verify`, `e2e-check`, `browser-check`                       | the checks and one smoke test; a whole scenario; one screenshot            | table                                                                   |
| `plan`, `plan-step`, `spec`                                  | any goal; the Skribly work package; one task                               | table                                                                   |
| `guide-tests`, the three writers, `prove-tests`, `test-loop` | what to test; write it; does it prove anything; run it                     | table; the writers check themselves with `test-smells.mjs`              |
| `learn`, `correct`, `train-skills`                           | remember; make impossible; set up a project                                | table                                                                   |

## 4. What the rebuild follows

1. `SKILL.md` stays inside its token budget; depth goes to `reference/`, linked from the step that needs it. No budget
   was raised.
2. A script where counting or comparing is surer than prose, with tests, a few lines of output, and exit codes.
3. A decision table with a default where the reader has to choose.
4. A worked example with the real output of the script, then the cases that go wrong.
5. `security-audit` no longer loads its grep list in every run: the script reads the patterns.

## 5. Public work looked at

Read on 2026-12-30: README, file tree, and the licence GitHub reports. Topics and structure only; no text and no code
was taken.

| Source                                                                                                                        | Licence                            | What we looked at                                               |
| ----------------------------------------------------------------------------------------------------------------------------- | ---------------------------------- | --------------------------------------------------------------- |
| [Agent Skills specification](https://agentskills.io/specification)                                                            | documentation                      | limits, folders, optional fields                                |
| [Anthropic: skill authoring best practices](https://platform.claude.com/docs/en/agents-and-tools/agent-skills/best-practices) | documentation                      | short bodies, one level of references, check loops, evals first |
| [anthropics/skills](https://github.com/anthropics/skills)                                                                     | none for the repository as a whole | how large skills split their files                              |
| [obra/superpowers](https://github.com/obra/superpowers)                                                                       | MIT                                | debugging as a method: root cause, waiting for a condition      |
| [addyosmani/agent-skills](https://github.com/addyosmani/agent-skills)                                                         | MIT                                | which stages of the work a collection covers                    |
| [mattpocock/skills](https://github.com/mattpocock/skills)                                                                     | MIT                                | feedback loops, one name per thing                              |
| [getsentry/skills](https://github.com/getsentry/skills)                                                                       | Apache-2.0                         | security review: follow the data before reporting               |
| [trailofbits/skills](https://github.com/trailofbits/skills)                                                                   | CC-BY-SA-4.0                       | checking findings for false alarms                              |
| [wshobson/agents](https://github.com/wshobson/agents)                                                                         | MIT                                | topics: incidents, objectives, evaluation                       |
| [github/awesome-copilot](https://github.com/github/awesome-copilot)                                                           | MIT                                | topics                                                          |

## 6. Left for later, by value

1. `wcag-audit`: a reference on forms (labels, errors, grouping, autofill, timeouts).
2. `upgrade`: a worked upgrade of one major version.
3. `orchestrate`: a check that parallel tasks share no file.
4. `load-test`: how to choose the load; `correct` and `estimate`: worked examples.
5. A test for `shot.mjs` of `browser-check`.
6. Live evals of the rebuilt skills: only the static ones have run, so nothing here says how much better an agent works
   with them.
