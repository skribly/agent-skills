---
name: record-docs
description: Writes or updates the as-built documentation of an important feature or decision after it works - what it does, how it is built (the modules, the data, the flow), the decisions and their reasons, how to run and test it, and its limits, in the project documentation folder, so the next person or agent reads one page instead of the code. Short, factual, from the code as it is. Use for "/record-docs", "$record-docs", "document this feature", "write down how this works", "record the decisions and how to test it".
license: MIT
compatibility: Requires Node.js 20+ for scripts/docs-page.mjs.
metadata:
  title: Record how a feature is built
  category: docs
  tags: docs, as-built, decisions
  version: 0.4.0
---

# Record docs

Project first: read `.skribly/project.json` and `.skribly/lessons.md` when they exist; their commands, conventions and lessons win over guesses. No profile: suggest the `project` skill once.

## Where

The project's docs folder (`.docs/`, `docs/`) in the existing layout; one page per feature (`<area>/<feature>.md`). Find an existing page first (`node scripts/docs-page.mjs find <words>`) and update it rather than adding a second one. A decision with alternatives gets its own record if the project keeps decision records (the `adr` skill).

## Page

```
# <feature>
What it does: <one or two sentences for a user>
How it is built: <modules with paths, the data it stores, the flow in 3-6 steps>
Decisions: <choice> - <why> (<date>)
Run and test: <commands>
Limits: <what it does not do, known issues>
```

## Rules

- Write from the code as it is now (cite paths), not from the plan.
- Link the page from the docs index and, if the project has one, from the README's docs section; `node scripts/docs-page.mjs check <page>` names a missing part or link.
- Language files and the changelog are the `docs-sync` and `release-notes` skills' job; this skill only notes when they are missing.
