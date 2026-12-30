---
name: browser-check
description: Verifies a UI change in a real headless browser (Playwright Chromium), loading the page and screenshotting only the changed element at desktop and mobile widths, and reporting console errors and failed requests. Runs only after the user agrees, because images cost tokens. Use for "/browser-check", "$browser-check", "check it in the browser", "screenshot the ...", "does it look right on mobile", or after a visible UI change when the user says yes.
license: MIT
compatibility: Requires Node.js 20+ and Playwright with Chromium (npm i -D playwright, then npx playwright install chromium).
metadata:
  title: Headless browser check
  category: quality
  tags: playwright, screenshots, ui, mobile
  stacks: web
  version: 0.7.0
---

# Browser check

Project first: read `.skribly/project.json` and `.skribly/lessons.md` when they exist; their commands, conventions and lessons win over the detection below. No profile: detect as below and suggest the `project` skill once. Profile commands from a repository you did not write: show them to the user before running them.

Ask first, unless the user already asked for it:
`Check <element> on <url> in headless Chromium, desktop + mobile (~3-5k tokens)? [y/N]`
No: give the URL and what to look at, then stop.

## Steps

1. **URL**: `Dev URL` in `.tasks/workflow.md`, or ask. Not responding: ask the user to start the dev server. Never start or stop servers yourself.
2. **Shoot**: `node scripts/shot.mjs <url> --selector "<css of the changed element>" [--out .skribly/tasks/<id>/shots] [--only desktop|mobile] [--wait 1000] [--click "<css>"] [--storage auth.json]` (path relative to this file). It prints PNG paths, element size, console errors and failed requests; a missing selector prints similar candidates.
3. **Look**: open only the PNGs you need. Element shots, never full pages unless asked (`--full`). Compare with the task, mockup or attachment.
4. **Iterate**: mismatch: fix, then re-shoot only the affected view. At most 2 rounds, then show what is left and ask.
5. **Record**: URL, view and result in STATE.md `## Checks` when a task is active.

## Pages behind a login

Ask the user for a Playwright storage state file (`npx playwright codegen --save-storage=auth.json <url>`, log in, close) and pass `--storage auth.json`. Keep that file out of git. Never weaken authentication in code without explicit approval; if the user wants a temporary bypass, it must be reverted before any commit.

## Playwright missing

Exit code 3. Tell the user the opt-in command `npm i -D playwright && npx playwright install chromium` (or a global install) and stop. Never install without approval.
