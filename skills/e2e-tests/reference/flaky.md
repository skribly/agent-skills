# Flaky Playwright tests: triage and fixes

## Reproduce

```bash
npx playwright test path/to.spec.ts -g "test title" --repeat-each=20 --workers=4 --retries=0 --trace=retain-on-failure
npx playwright test ... --project=webkit          # browser-specific?
CI=1 npx playwright test ...                       # CI-only settings (workers, retries, baseURL)?
```
Compare a passing and a failing trace: the first divergent network response or DOM state is usually the cause.

## Common causes and fixes

| Symptom | Cause | Fix |
|---|---|---|
| element not found / detached | asserting before render or after re-render | web-first assertion (`await expect(loc).toBeVisible()`), locate after the action that renders it |
| wrong text, passes on retry | data loaded asynchronously | `await expect(loc).toHaveText(...)` (auto-retries) or `await page.waitForResponse(...)` around the trigger |
| click does nothing | element covered (cookie banner, animation) or not yet hydrated | dismiss overlays in a fixture, wait for an app-ready signal, `toBeEnabled()` before click |
| fails only in parallel | shared user or data between tests | unique data per test (`test.info().workerIndex`), per-worker accounts, API-created fixtures |
| fails at midnight / in CI | time zone or clock | `timezoneId` and `locale` in config, `page.clock` to freeze time |
| order-dependent | test relies on state from another test | each test sets up its own state; `test.describe.configure({ mode: 'serial' })` only for a real sequence |
| network flakiness | third-party scripts, real external APIs | `page.route('**/analytics/**', r => r.abort())`, stub external APIs |
| visual diffs | fonts, animations, dynamic content | `animations: 'disabled'`, mask dynamic regions, run screenshots in one OS image |
| `waitForTimeout` in code | a guess at timing | remove; wait on a condition (`expect.poll`, `waitForResponse`, `waitForURL`) |

## Rules

- Fix the root cause; keep `retries` for CI noise only, never to hide a known race.
- Quarantine only with an issue link: `test.fixme('...', ...)` plus a tracker id, and tell the user.
- After the fix, prove it: the same `--repeat-each=20` run must pass.
