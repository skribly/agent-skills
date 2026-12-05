---
name: learn
description: Records a confirmed lesson about the current project (a command that works, a convention the team follows, a pitfall that cost time) in .skribly/lessons.md under a scope (All, CI or one module) with the date and the skill it came from, only after the user agrees, so every skill starts smarter next time. Also lists, prunes and promotes lessons into .skribly/project.json, and prints only the lessons for the files a diff changes. Never stores secrets. Use for "/learn", "$learn", "remember this", "note that for next time", "what have we learned about this project", or at the end of task, test-loop, review and debug.
license: MIT
compatibility: Requires Node.js 20+ for the lessons script.
metadata:
  title: Project lessons
  category: meta
  tags: lessons, memory, conventions, self-improvement
  version: 0.4.0
---

# Learn

Lessons live in `.skribly/lessons.md`, next to the project profile `.skribly/project.json` (written by the `project` skill). Every skill reads both before it starts. Reply in the user's language.

## 1. What counts as a lesson

Only something **confirmed in this project**, useful next time, and true for everyone who works on it:

- `command`: a command that works, with when to use it (`php artisan test --filter=Cart` runs one test class in 2 s).
- `convention`: a rule the team follows that the code does not show (prices are stored in cents, never floats).
- `pitfall`: a trap and how to avoid it (the e2e suite needs `npm run db:seed` first, otherwise logins fail).

Not a lesson: guesses, one-off facts about a single task, personal preferences of the agent, anything already in the profile, AGENTS.md or CLAUDE.md.

## 2. Scope

Each lesson sits under a scope heading, so a skill reads only the lessons for the files it changes:

- `All` (the default): true for any change. Lines above the first heading count as `All`.
- `CI`: the pipeline files (`.github/workflows/`, `.gitlab-ci.yml`, `Jenkinsfile` and their like).
- `<module>`: a folder name (`cart` matches any `cart/` folder), a path (`src/cart`) or a glob (`*.sql`, `packages/*/src/**`).

Pick the narrowest scope that is still true. `node scripts/lessons.mjs for-diff --base <base>` prints only the lessons whose scope matches the branch and working tree changes; file paths instead of `--base` check those files.

## 3. Ask, then write

1. Propose one line, at most 300 characters, in English: `Lesson (pitfall, scope src/cart): <text>. Save to .skribly/lessons.md? [y/N]`.
2. Only on yes: `node scripts/lessons.mjs add --source <skill that learned it> --kind command|convention|pitfall [--scope <scope>] "<text>"` (path relative to this file). It adds the date, files the line under its scope heading, skips duplicates and refuses text that looks like a secret.
3. Never write tokens, passwords, keys, personal data or connection strings with credentials. Name where the value lives instead (`DB_PASSWORD in .env`).

## 4. Review and promote

- `node scripts/lessons.mjs list [--scope <scope>]` shows them. Outdated or wrong: delete the line after the user agrees.
- A `command` lesson that replaces a profile command (for example the right test command): offer to put it in `.skribly/project.json` `commands`; a lasting `convention` can go into `conventions.notes`. Hand edits there are never overwritten by detection.
- More than about 30 lessons: suggest merging related ones or moving stable rules into AGENTS.md.

## Report

`added: <line>`, `already known`, `not saved: <reason>`, or the list.
