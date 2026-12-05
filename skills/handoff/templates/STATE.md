---
task: <id or slug>
title: <one-line title>
tracker: <redmine | jira | github | gitlab | linear | skribly | none>
branch: <current task branch>
base: <base branch>
status: <planning | in-progress | blocked | review | done>
size: <S | M | L>
next: <one concrete action the next agent can execute without other context>
updated: <YYYY-MM-DD HH:MM>
by: <claude | codex | cursor | gemini | opencode | windsurf | copilot | human>
---
## User notes (always apply)
<!-- verbatim standing instructions from the user; never shorten or drop -->

## Goal
<1-2 lines: what "done" means>

## Done
- <stage>: <result> (<commit hash if committed>)

## Changed files
- <path>: <what changed and why>

## Checks
- `<exact command>`: <pass | fail: one-line reason | not run>

## Decisions
- <decision>: <reason> (rejected: <alternative>)

## Open questions
- <question for the user or the reporter>
