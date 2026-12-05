# How agent-skills saves tokens

Usage limits and cost depend on how much text goes through the model. agent-skills keeps that small in five ways.

## 1. Load on demand

An agent keeps only each skill's name and description in context (one line per skill). The `SKILL.md` body is read
when the skill runs, and `reference/*.md` files only when a step needs them. Every `SKILL.md` is at most 110 lines;
`agent-skills manifest --check` enforces it in CI, together with a token budget per skill: the measured table is
[tokens.md](tokens.md) (`agent-skills tokens` prints it). `agent-skills init` installs only the skills that fit the
project's stack, so an agent lists fewer descriptions in a project. Always-loaded files (AGENTS.md, CLAUDE.md) stay short pointers to
`.docs/` (the `project-docs` skill).

## 2. Scripts do the mechanical work

Fetching, parsing, counting and filtering are done by scripts that print only what the model needs. Measured on real
projects (bytes; roughly 4 bytes per token):

| Task                                                                | Raw input the model would read | Script output | Saved |
| ------------------------------------------------------------------- | -----------------------------: | ------------: | ----: |
| Lighthouse report (`pagespeed/psi.mjs`)                             |                        455,534 |           754 | 99.8% |
| Test run log, 86 tests, all green (`test-loop/squeeze.mjs`)         |                         27,098 |            86 | 99.7% |
| `npm audit --json` on a 300-package app (`security-audit/deps.mjs`) |                         20,555 |         2,126 |   90% |
| `git log -60` to learn the commit style (`commit/convention.mjs`)   |                          7,415 |           739 |   90% |
| GitHub issue + comments JSON (`task/tasks.mjs fetch`)               |                          8,178 |         1,018 |   88% |
| SQL log of one request with an N+1 (`perf-backend/query-log.mjs`)   |                          4,204 |           490 |   88% |
| `package.json` to find test/lint commands (`stack.mjs`)             |                          2,122 |           275 |   87% |

Re-fetching a task prints only new comments and changed fields, so returning to a task costs a few lines instead of
the whole ticket again. Failing test runs print the failing blocks with `file:line` and the summary, never the full log.

## 3. Ask before expensive actions

Screenshots cost about 1-2k tokens each, so `browser-check` asks first and shoots only the changed element.
Local Lighthouse, full test suites and load tests are proposed, not run silently.

## 4. Sessions that restart cheaply

`STATE.md` (about 30 lines) holds the goal, what was done, changed files, check results, decisions and one concrete
next step. After a stage: `/clear` (Claude), `/new` (Codex) or a new chat, then `/task` or `/handoff resume`. This is
cheaper and more precise than dragging a long transcript or relying on automatic compaction. Changing model or
effort only between stages keeps the prompt cache warm.

## 5. Working rules

The `token-saver` skill gives every agent the same habits: search before reading, read line ranges, never open
lockfiles or build output, short command forms (`git status --short`, `--stat`), edit instead of rewrite, results
first in answers, and subagents with narrow briefs for wide searches.

## Measure it yourself

```bash
npm test > raw.log 2>&1; node skills/test-loop/scripts/squeeze.mjs < raw.log | wc -c; wc -c raw.log
node skills/pagespeed/scripts/psi.mjs --file lighthouse.json | wc -c; wc -c lighthouse.json
```
