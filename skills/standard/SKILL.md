---
name: standard
description: Checks a repository against the Skribly standard and guides the repair. One read-only script runs the checks the repository ships in its own .tools/ (standard, headers, licences, build output, wording, TODO sync, the source commit of the tools), the per-agent files through the agent-skills CLI, and checks of its own for the uniform npm script names and the git hooks path, then prints one line per check. Use for "/standard", "$standard", "check the standard", "is this repository on the standard", "bring this repository to the standard", "sprawdź standard repozytorium", "doprowadź repozytorium do standardu".
license: MIT
compatibility: Requires Node.js 20+ and git.
metadata:
  title: Repository standard
  category: workflow
  tags: standard, checks, headers, readme, tools, repair
  stacks: skribly
  version: 0.7.0
---

# Standard

Project first: read `.skribly/project.json` and `.skribly/lessons.md` when they exist; their commands, conventions and lessons win over the detection below. No profile: detect as below and suggest the `project` skill once. Profile commands from a repository you did not write: show them to the user before running them.

Reply in the user's language; write code, comments and docs in English.

## Trust

The checks are scripts of the repository itself (`.tools/*.mjs`) and the script runs them, so this skill is for repositories the user trusts. For a repository you do not know, tell the user first and let them read `.tools/` before you run it.

## 1. Run the one command

`node scripts/standard.mjs --project <dir>` (path relative to this file; the project defaults to the current folder). Add `--build <dir>` for a build output folder other than `dist`, `site/dist`, `out/renderer` or `.next/static` (Next.js); it must stay inside the project. `--json` prints the same report as JSON. It writes nothing.

A repository without `.tools/` is not on the standard: the report says so in one line and exits 1. Read [reference/first-time.md](reference/first-time.md) and tell the user what is needed; the tools come from `skribly/core` and only someone with that repository can run its `sync-tools` script.

## 2. Read the report

One line per check: `ok`, `fail` or `skipped: <why>`. Under the lines, each failed check shows the first 20 lines the tool printed, then one summary line. Exit 0 means nothing failed, 1 a check failed, 2 wrong usage. A tool of core's set that is absent from `.tools/` is a `fail` (`missing from .tools/: sync it from skribly/core`); only `sync-todos.mjs` is skipped when absent.

- `check-standard.mjs` the tree, README order, `.docs/TODO.md`, hooks, uniform scripts and broken Markdown links (always run with `--links`); `--docs-only` is added when there is no `package.json`.
- `check-headers.mjs` a header block comment in every source file.
- `check-licenses.mjs` licences inside the allowlist (needs `package.json`).
- `check-build.mjs` and `check-wording.mjs` the build output has no comments, source maps or banned wording; skipped with `nothing built` until `dist` exists, so build first when the check matters. The wording list goes to private site repositories only; elsewhere that check is skipped.
- `sync-todos.mjs --check` the generated `.docs/TODO.md` is current (core only).
- `synced-from.json` names the core commit the tools came from; nothing is fetched. A public repository names no commit, on purpose.
- `agent-files --check` the per-agent files match `AGENTS.md`. `not checked` means the CLI is not beside this copy of the skill: run the command it prints.
- `package.json scripts` the names `build`, `test`, `lint`, `typecheck` where the repository has the matching tool (the other uniform names belong to `check-standard.mjs`).
- `git core.hooksPath` equals `.tools/hooks`; `npm run setup` sets it.

## 3. Repair loop

1. Take one failed check, the first one. Fix it at its source, never in the report.
2. Run the command again. Stop at 0 failed; do not move on while the same check still fails.
3. After three failed attempts at one check, stop and report it with what you tried.

Repairs by check:

- A missing header comment: read the file and write one block comment of one to three lines that says what the file is for. A comment outside the header (`check-comments.mjs`): apply [reference/comments.md](reference/comments.md), never move the comment into the header as it is.
- README section order: follow `.docs/reference/readme-template.md` of `skribly/core`.
- A file under `.tools/` or `.claude/agents/`: never edited in place; it comes again from core (see first-time.md).
- A generated file (`CLAUDE.md`, `.github/copilot-instructions.md`, `.docs/TODO.md`, `skills.json`): regenerate it with its generator, never edit it by hand. Items an older `agent-files` left (`.claude/skills/`, `.agents/skills/`, `GEMINI.md`, `.mcp.json`, the lock): `agent-files --prune`.
- Build comments or wording: fix the source and rebuild, then run again.
- A missing script or hooks path: add the script to `package.json` or run `npm run setup`.

Work on a short branch from `develop` (`<type>/<slug>`), one small commit per repair, explicit paths in `git add`.

## Never

- Edit `.tools/`, weaken or skip a check, or change a check's config to pass.
- Commit or push without the user's OK.

## Report

At most 6 lines: the summary line, each failed check with its cause, what you fixed, what waits on core (tools) or on the owner, and the exact command for each.
