---
name: improve
description: Runs a short, interactive session of small improvements after a feature works - the user names what bothers them (spacing, a label, a slow step, an edge case), the agent fixes one item at a time with the smallest change, shows the result and waits for the next note. Nothing outside the named item changes, and every item is checked before the next. Use for "/improve", "$improve", "let us polish this", "small fixes", "tweak it live".
license: MIT
compatibility: Requires git and Node.js 20+ for scripts/items.mjs.
metadata:
  title: Small improvements, live
  category: workflow
  tags: improve, polish, ux
  version: 0.4.0
---

# Improve

Project first: read `.skribly/project.json` and `.skribly/lessons.md` when they exist; their commands, conventions and lessons win over guesses. No profile: suggest the `project` skill once.

## Loop

1. Ask for the list of what bothers the user, or take it from their message. Number the items with `node scripts/items.mjs add "<item>"...` (kept in `.tasks/improve.md`); `next` names the open one.
2. Take one item. Find the smallest change that fixes it (one file if possible). Say in one line what you will change.
3. Change it, run the checks that cover that file (the `test-loop` skill), and show the result: the diff stat, and for UI a screenshot from a headless browser at the width that mattered.
4. Wait for "ok", "next" or a correction. Do not batch items and do not fix things nobody named; note them at the end instead.
5. Close each item with `done <n> "<result>"`, keep side findings with `noticed "<thing>"`; after the last item print `summary`: one line per item and what you noticed but did not touch.

## Rules

- No refactors, renames or new dependencies in this skill; propose them as separate tasks.
- Every visible text change goes into both language files with the same key.
- Stop after 10 items or when the user says so, and suggest the `commit` skill.
