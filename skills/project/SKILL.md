---
name: project
description: Detects how the current project is built and worked on (stack, languages, frameworks, package manager, install, dev, build, test, lint, typecheck and format commands, commit style and language, base branch, CI and containers) and keeps it in .skribly/project.json, the Skribly project profile every other skill reads first. Never overwrites values a person set by hand. Use for "/project", "$project", "detect the project", "set up the project profile", "which commands does this repo use", or when another skill finds no .skribly/project.json.
license: MIT
compatibility: Requires Node.js 20+ and git; reads the versions of the project's own toolchain when it is installed.
metadata:
  title: Project profile
  category: workflow
  tags: setup, detection, conventions, profile
  version: 0.4.0
---

# Project

The profile is `.skribly/project.json` (schema: [schema/project.schema.json](schema/project.schema.json), the same as `@skribly/core`). Every skill reads it first; this skill writes it. Reply in the user's language.

## 1. Detect

`node scripts/project.mjs` (path relative to this file) reads package.json and lockfiles, pyproject, composer.json, go.mod, Cargo.toml, Gradle/Maven, Dockerfiles and compose, CI files, the README and the last 50 commits, then writes the profile. `--dry-run` shows it without writing, `--json` prints everything.

- Values a person changed or added by hand are kept; the script lists them as `kept by hand`. A value a person deleted stays deleted.
- `.skribly/project.detected.json` holds the last detection so the next run can tell the two apart. Commit both files with the project.
- Not valid JSON or not matching the schema: the script writes nothing and says why. Fix the file, then run again.

## 2. Confirm with the user

Show the printed summary and ask: `Are these commands and conventions right? [Y/edit]`.

- Edit: change `.skribly/project.json` directly (for example `commands.test`, `conventions.codeLanguage`, `conventions.notes`). Hand edits win over every later detection.
- Tracker: add `"tracker": { "url": "<Tracker base URL>", "projectKey": "<KEY>" }` when the project is filed in Skribly Tracker; never put a token here.
- Run each command the user is unsure about once (ask first for long ones) and fix what fails.

## 3. Work folders

`node scripts/tasks-folders.mjs` writes `.tasks/plans/README.md` and `.tasks/specs/README.md` (naming, contents, how a plan links its specs, the life cycle draft, approved, done, archived) when they are missing; an existing README is kept. `.tasks/` stays out of git; the script notes a `.gitignore` without it.

## 4. Keep it current

- Run again after a stack change (new framework, package manager, CI). `agent-skills install --scope project` runs it too.
- A command proven better during work (for example a faster test command) goes into the profile by hand after the user agrees, or into `.skribly/lessons.md` through the `learn` skill.

## Report

The summary lines from the script, then one line: what the user changed, or `profile confirmed`.
