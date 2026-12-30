---
name: wcag-audit
description: Reviews changed UI against WCAG 2.2 level AA, running axe-core through Playwright when available and otherwise a targeted manual checklist, and returns concrete code fixes per issue (element, success criterion, fix). Use for "/wcag-audit", "$wcag-audit", "accessibility check", "a11y review", "is this WCAG compliant", "check contrast, keyboard or screen reader support" on components, templates or pages.
license: MIT
compatibility: Requires Node.js 20+ and Playwright with Chromium plus axe-core, in the project or in global npm.
metadata:
  title: WCAG 2.2 AA audit
  category: audit
  tags: accessibility, wcag, a11y, axe
  stacks: web
  version: 0.7.0
---

# WCAG 2.2 AA audit

Project first: read `.skribly/project.json` and `.skribly/lessons.md` when they exist; their commands, conventions and lessons win over the detection below. No profile: detect as below and suggest the `project` skill once. Profile commands from a repository you did not write: show them to the user before running them.

Scope: the changed UI (`git diff --name-only <base>...` filtered to components, templates and styles) unless the user names a page or URL.

## 1. Automated pass (if possible)

- URL: `Dev URL` in `.tasks/workflow.md` or ask. Not responding: ask the user to start the dev server; never start or stop servers yourself.
- `node scripts/axe.mjs <url> [--selector "<css>"] [--mobile] [--storage auth.json] [--axe-only]` (path relative to this file) prints axe-core's violations grouped by rule (impact, WCAG criterion, selectors, a short HTML snippet, "needs review" items), then the findings of Skribly's shared rules: target size (2.5.8, and 44 px touch advice with `--mobile`), focus order (2.4.3), focus not obscured (2.4.11) and focus visible (2.4.7). [rules/README.md](rules/README.md) defines them; the Skribly browser extension runs the same set.
- The shared rules walk the keyboard focus over the page (no click, no typing; focus and scroll are put back). `review` lines need your eyes, and so does a focus jump back to the top of the next column, often the right reading order.
- It needs `playwright` and `axe-core` resolvable from the project (or globally). Exit code 3 means unavailable: continue with step 2 and tell the user the opt-in command `npm i -D playwright axe-core && npx playwright install chromium`. Never install without approval.
- Automated tools catch roughly a third of issues. Step 2 is always required for the changed elements.

## 2. Manual pass on the changed code

Use [reference/checklist.md](reference/checklist.md): per criterion, what to look for and what to grep. Give extra attention to the criteria new in 2.2: 2.4.11 Focus Not Obscured, 2.5.7 Dragging Movements, 2.5.8 Target Size (24 by 24 px), 3.2.6 Consistent Help, 3.3.7 Redundant Entry, 3.3.8 Accessible Authentication.

## 3. Report

| Impact | Criterion | Where | Problem | Fix |
|---|---|---|---|---|
| serious | 1.4.3 Contrast | `.btn-ghost` (Button.vue:14) | 2.9:1 on white | text `#1d4ed8` gives 6.7:1 |

- Order by impact: critical, serious, moderate, minor.
- Fixes are concrete snippets in the project's framework and design tokens.
- List what still needs a human check (screen reader pass, 400% zoom, reduced motion, real keyboard walk-through), one line each with how to do it.
- Do not change code unless asked; then fix and re-run the same checks.
