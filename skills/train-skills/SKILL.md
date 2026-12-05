---
name: train-skills
description: Fits the skills to a new project in one loop - runs agent-skills init (stack, commands and conventions into .skribly/project.json, only the skills that fit, for every agent), reads the profile, runs the project's checks once, records the lessons it confirmed with a scope and a file-line or commit citation through the learn skill after the person's OK, and proposes small project-specific skills under .agents/skills with the person's OK. Use for "/train-skills", "$train-skills", "train the skills for this project", "set up agent-skills here", "fit the skills to this repo", or on the first session in a repository without .skribly/project.json. Not for "training a machine learning model" or "writing a new skill from scratch".
license: MIT
compatibility: Requires Node.js 20+, git and the agent-skills CLI (npx github:skribly/agent-skills or a clone); runs the project's own commands.
metadata:
  title: Train the skills for a project
  category: meta
  tags: setup, onboarding, lessons, project-skills, init
  version: 0.4.0
---

# Train skills

One loop that leaves a project with the right skills, a checked profile and its first lessons. Reply in the user's language. Never commit, push or install packages without the person's OK.

## 1. Init

Run `agent-skills init --dry-run` in the project root, show the summary, then `agent-skills init` after the person agrees.

- It detects the stack, commands and conventions into `.skribly/project.json` (values set by hand are kept), installs the skills that fit the stack into every agent the person uses (project scope, one copy per agent) and writes `.tasks/plans/README.md` and `.tasks/specs/README.md`.
- Wrong agents: `--agents claude,codex`. A skill the person does not want: `agent-skills project disable <skill>`; one that was left out: `agent-skills project enable <skill>`.
- A second run changes nothing; run it again after a stack change.

## 2. Read the profile

Read `.skribly/project.json`, `.skribly/lessons.md` (if any), `AGENTS.md` and the README's first section. Ask the person to confirm the commands and the base branch in one question; fix the profile by hand on their answer (hand edits win over later detection).

## 3. Run the checks once

Run the profile's `install` (only with the person's OK), then `lint`, `typecheck` and `test` once each, the long ones after asking. For each command note: passed, failed with the first real error line, or missing. Do not fix the project's code in this loop; a failing check is a finding to report.

## 4. Record what was confirmed

For each fact proven in step 3 or read in the code (a command that works, a convention the code does not show, a pitfall that cost time):

1. Find its source: `path/to/file:line` or a commit (`git log -S '<text>' --oneline -n 3`). No source, no lesson.
2. Propose one line with its scope: `Lesson (pitfall, scope src/cart, src/cart/price.ts:41): <text>. Save? [y/N]`.
3. Only on yes, save it with the `learn` skill (`--source train-skills`, the narrowest true scope, the citation in the text).

At most five lessons in the first loop; guesses and one-off facts are not lessons.

## 5. Propose project skills

When the project repeats a procedure no installed skill covers (a release ritual, a data refresh, a module scaffold), propose a small skill:

- Name `<project>-<topic>` (lowercase kebab-case, not the name of a library skill), folder `.agents/skills/<name>/` with one `SKILL.md`: front matter `name` and a `description` that says when to use it, then at most 40 lines of steps, each step citing the file or command it comes from.
- Show the file before writing it; write it only after the person's OK. Claude Code reads `.claude/skills/`, so ask whether it also needs the skill there.
- Later sessions refine it with `learn`; nothing is installed or published from it.

## Report

Five lines: what init found and installed, the profile corrections, each check (passed, failed: line, missing), the lessons saved, the project skills written or proposed.
