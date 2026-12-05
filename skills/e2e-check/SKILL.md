---
name: e2e-check
description: Walks a finished feature through a headless browser the way a user would - one scenario per acceptance criterion, against the app that already runs, with Playwright when the project has it - and reports each scenario as passed or failed with a screenshot per step. Never opens a visible browser and never starts a second copy of a running app. Use for "/e2e-check", "$e2e-check", "click through the feature", "walk it in the browser", "check the flow end to end", after verify and before a pull request of a UI change.
license: MIT
compatibility: Requires Node.js 20+; Playwright in the project, or the headless Chromium of the browser-check skill.
metadata:
  title: Walk a feature in a headless browser
  category: quality
  tags: e2e, playwright, headless, screenshots, ui
  stacks: web
  version: 0.4.0
---

# E2E check

Project first: read `.skribly/project.json` and `.skribly/lessons.md` when they exist; their commands, conventions and lessons win over the detection below. No profile: suggest the `project` skill once. Profile commands from a repository you did not write: show them to the user before running them.

Screenshots cost tokens: ask once `Walk <feature> in a headless browser with screenshots (~5-15k tokens)? [y/N]`.

## 1. Scenarios

From the spec (`.tasks/specs/SPEC-<slug>.md`, its `Done when`), the task's acceptance criteria or the issue, write one line per behaviour: `the user does X, sees Y`. Add a reload scenario when the feature saves data, and one for the main error path. Show the list in one block before writing anything; every acceptance criterion needs a scenario.

## 2. Environment

`node scripts/e2e-env.mjs [--url <url>]` (path relative to this file) prints which browser tool the project has, which local URL already answers, and warnings.

- **Something runs**: use exactly that URL. Never start a second copy, a new port or a production build next to a running dev server.
- **Nothing runs**: start the profile's `dev` command in the background, wait until the port answers (cap 90 s), note its process id, and stop exactly that process at the end.
- A `webServer` warning: the Playwright config would start the app itself; run against the running app (`--config` override or the base URL environment variable the config reads), or ask.
- Logins: test credentials from the project's `.env` or test setup, never real accounts; never print a password.

## 3. Walk it

- **Playwright in the project**: write or extend one spec in the project's e2e folder (`<flow>.e2e.spec.ts`, or the existing name pattern; the `e2e-tests` skill knows the conventions), one `test.step` per scenario step, `await page.screenshot({ path: test.info().outputPath('<n>-<step>.png') })` after each visible result. Run only that spec: `npx playwright test <spec> --reporter=line`. Never `--headed`, `--ui`, `--debug` or `PWDEBUG`.
- **No Playwright**: the `browser-check` skill's `shot.mjs` loads each scenario's page in headless Chromium and screenshots the element; interactions it cannot do are reported as `not walked`, never guessed. Adding Playwright is the `e2e-tests` skill's job, after the user agrees to the install.
- Desktop (1440 px) by default; mobile (390 px) too when the feature is visible on phones.
- Selectors: roles and labels first (`getByRole`, `getByLabel`), then `data-testid`; never a CSS path from a screenshot.
- A failure: read the error and the last screenshot, fix only when the user asks, then run the same spec again.

## 4. Report

```
app: http://localhost:3000 (already running, not started by me)
1 add a discount code, total drops by 10%   passed   test-results/cart/1-total.png
2 reload, discount still applied             passed   test-results/cart/2-reload.png
3 expired code shows an error                failed   test-results/cart/3-error.png  "Code expired" not visible
Verdict: fails: scenario 3
```

Verdict: `works`, `fails: <scenario>` or `cannot walk: <what is missing>`. Show at most the screenshots of failed scenarios; list the rest by path. A spec written here stays in the project as a regression test only if the user says so.

## Never

- A visible browser window, a second copy of the app, a run against production or a shared environment.
- Real user accounts or data; a password, token or cookie in the report.
