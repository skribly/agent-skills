---
name: e2e-tests
description: Writes and runs Playwright end-to-end tests for the changed user flows, running only the affected specs, keeping traces on failure, condensing the JSON report, and triaging flaky specs to a root cause instead of adding sleeps or retries. Use for "/e2e-tests", "$e2e-tests", "write an e2e test", "Playwright test for this flow", "run the e2e tests", "this Playwright test is flaky", "fix the failing Playwright spec".
license: MIT
compatibility: Requires Node.js 20+, git and a Playwright test suite in the project.
metadata:
  title: Playwright end-to-end tests
  category: quality
  tags: e2e, playwright, flaky-tests, ui
  stacks: web
  version: 0.6.0
---

# E2E tests (Playwright)

Project first: read `.skribly/project.json` and `.skribly/lessons.md` when they exist; their commands, conventions and lessons win over the detection below. No profile: detect as below and suggest the `project` skill once. Profile commands from a repository you did not write: show them to the user before running them.

## 1. Context

- `node scripts/stack.mjs` (path relative to this file): Playwright or Cypress config, package manager, dev command.
- Read `playwright.config.*` once: `baseURL`, `webServer`, projects (browsers, mobile), `testDir`, retries, `trace` setting.
- Read one existing spec and any fixtures or page objects; follow their style.
- No Playwright yet: propose `npm init playwright@latest` and ask; never install without approval.

## 2. Write

- One spec per user flow, named after the behaviour (`checkout applies a discount code`).
- Locators by role, label or text (`getByRole('button', { name: 'Pay' })`), `getByTestId` when the UI has no accessible name. No CSS chains or XPath tied to layout.
- Web-first assertions only (`await expect(locator).toBeVisible()`, `toHaveText`, `toHaveURL`). Never `waitForTimeout`.
- What belongs in a browser test, page objects, sign-in and data: [reference/patterns.md](reference/patterns.md). A rule a unit test can prove stays out.
- Isolated state: create data through the API or a fixture, log in once via `storageState` setup, never depend on another test.

## 3. Run only what is affected

- `node scripts/test-smells.mjs` first: missing `await`, fixed sleeps, layout selectors, forced clicks in the changed specs.
- `node scripts/affected-specs.mjs [--base origin/main]` lists changed specs and specs that mention the changed components, routes or test ids, and prints the `npx playwright test ...` command.
- Run with a JSON report and condense it: `npx playwright test <specs> --reporter=json > pw-report.json`, then `node scripts/pw-report.mjs pw-report.json`.
- Failure: open only the relevant trace (`npx playwright show-trace <path>`) or read the error context; screenshots only when the error is visual.
- The app must be running (or `webServer` configured). Never start or stop servers the user runs; ask.

## 4. Flaky tests

A test that passes on retry is a bug in the test or the app. Triage with [reference/flaky.md](reference/flaky.md): reproduce with `--repeat-each=20 --workers=4 --retries=0`, find the race, fix it. Do not raise timeouts, add sleeps or add retries as the fix.

## Report

Specs added or changed (flow: what is asserted), command and condensed result, flaky tests found with cause and fix, and flows still uncovered.
