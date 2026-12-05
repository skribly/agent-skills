---
name: token-saver
description: Working rules that keep agent context and usage small, such as searching before reading, reading line ranges instead of whole files, condensing logs, delegating mechanical work to scripts, avoiding re-reads, and knowing when to /clear and resume from STATE.md. Use for "/token-saver", "$token-saver", "save tokens", "I'm close to the limit", "context is too long", "be cheaper", or when a session grows long.
license: MIT
compatibility: No scripts; needs only an agent that reads Agent Skills.
metadata:
  title: Token saver
  category: meta
  tags: tokens, context, cost, sessions
  version: 0.4.0
---

# Token saver

Project first: read `.skribly/project.json` and `.skribly/lessons.md` when they exist; their commands, conventions and lessons win over the detection below. No profile: detect as below and suggest the `project` skill once. Profile commands from a repository you did not write: show them to the user before running them.

## Reading

- Search first: `rg -n "<symbol>"` or `git grep -n`; then read only the line range around the hit (offset/limit, `sed -n '80,140p'`).
- Never open lockfiles, `node_modules`, `vendor`, `dist`/`build`, minified or generated files, large fixtures or binaries unless the task is about them.
- Do not re-read what is already in context; do not read a whole file to change one line.
- Structure: `git ls-files | head -50`, `ls`, `tree -L 2`; not recursive dumps.
- Big JSON/YAML/CSV: query it (`jq`, `node -e`, `head`) instead of reading it.

## Commands and logs

- Short forms: `git status --short`, `git diff --stat`, `git log --oneline -10`, `npm ls --depth=0`, quiet or dot reporters.
- Condense test and build output: `test-loop` skill's `squeeze.mjs`, or `| tail -n 40`, or `| grep -E "error|fail" -m 20`. Never paste a full log back.
- Verbose tools: redirect to a file, then grep the file.

## Writing

- Edit in place with small diffs; never rewrite a whole file to change part of it.
- Answer with the result first. No restating the question, no recap of unchanged code, no long plans for small tasks.

## Dividing work

- Mechanical or bulk work (renames across files, formatting, tracker fetches, statistics): a script or CLI, not the model.
- Wide exploration: one subagent with a narrow brief that returns a summary ("where is X configured? reply with paths and 5 lines"). Its tokens stay out of your context.
- Images cost 1-2k tokens each: element screenshots, not full pages, and only when needed.

## Sessions

- One task per session. When a stage is committed or the context is long: save state (`handoff` skill), then `/clear` in Claude Code, `/new` in Codex or a new chat elsewhere, and resume from STATE.md.
- Prefer `/clear` plus STATE.md over `/compact` for a new stage: a written state is smaller and more precise than a summary.
- Change model or effort only between stages; switching mid-session throws away the prompt cache.
- Keep always-loaded files (AGENTS.md, CLAUDE.md) short. Knowledge goes to `.docs/` (`project-docs` skill), procedures to skills, both loaded on demand.
