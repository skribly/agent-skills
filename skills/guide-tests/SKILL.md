---
name: guide-tests
description: Decides what deserves a test and where it goes - the three levels (unit with mocks at the boundary, integration with the real framework and database, end to end against the running app), one folder per domain under tests/, and the switch that turns each level on - read from the tests the project already has by a script that maps them by level and domain. Use for "/guide-tests", "$guide-tests", "what should I test", "where does this test go", "unit or integration", "how are tests organised here", and before writing tests in the task, spec and test-loop skills.
license: MIT
compatibility: Requires Node.js 20+ for the test map script.
metadata:
  title: Test guide
  category: quality
  tags: tests, unit, integration, e2e, layout
  version: 0.4.0
---

# Guide: tests

Project first: read `.skribly/project.json` and `.skribly/lessons.md` when they exist; their commands and conventions win over the defaults below. No profile: suggest the `project` skill once.

## 1. See what the project already does

`node scripts/test-map.mjs` (path relative to this file) prints the test files by level and domain, the layout (`tests folder` or `colocated`) and the switch that runs each level in any stack (scripts, pytest markers, PHPUnit suites, Go build tags, a Playwright config), or the one line to add when a level has none. **The existing layout wins**: a project with colocated `*.test.ts` files gets one more there, not a new `tests/` tree. The defaults below are for a project with no tests or no rule yet.

## 2. What deserves a test

- Behaviour a person or another module relies on: a calculation, a rule, a permission, a state change, a contract (an API response, an event, a file format).
- Every fixed bug: a test that fails before the fix and passes after, named after the case.
- An edge the code handles on purpose: empty, too large, malformed, concurrent, another time zone or locale.
- Not worth a test: a getter, a framework's own behaviour, a constant, a log line, private helpers tested through their public caller, generated code.
- A test asserts the result a user of the code sees, never the private steps (no mock call counts unless the call is the behaviour).

## 3. Three levels

| Level         | What it proves                                   | Runs against                                                     | Speed        |
| ------------- | ------------------------------------------------ | ---------------------------------------------------------------- | ------------ |
| `unit`        | one function or module, its rules and edges      | the code alone; mocks only at the boundary (network, clock, DB)  | milliseconds |
| `integration` | modules together with the real framework         | the real framework, a real test database or container, no mocks inside | seconds |
| `e2e`         | a user's path through the running app            | the app that already runs, through a headless browser or HTTP    | slow         |

Pick the lowest level that can prove the behaviour. A rule goes to `unit`; a query, a migration, a route with its middleware to `integration`; a flow across pages to `e2e` (written by the `e2e-tests` skill, walked by `e2e-check`).

## 4. Where tests live

Default layout: one folder per domain, the level in the file name.

```
tests/<domain>/<subject>.test.<ext>        unit
tests/<domain>/<subject>.int.test.<ext>    integration
tests/<domain>/<flow>.e2e.test.<ext>       end to end
tests/fixtures/<domain>/                   shared data, never a test
```

- `<domain>` is a business area (`cart`, `auth`, `billing`), not a technical layer (`services`, `utils`).
- Follow the language's own convention where it is strong: `test_<subject>.py` with markers, `<Subject>Test.php` in `tests/Unit` and `tests/Feature`, `<file>_test.go` beside the code with a build tag.
- One test file per subject; a helper used by three files moves to `tests/<domain>/helpers` or `tests/support`.

## 5. The switch for each level

- `unit`: always on. The default test command runs it; no network, no database, no secrets.
- `integration`: on with `TEST_INTEGRATION=1` (or the project's own: a `test:integration` script, `pytest -m integration`, a PHPUnit test suite, a Go `integration` build tag). Without the switch each file skips with one line saying what it needs.
- `e2e`: on with `TEST_E2E=1` and `E2E_BASE_URL` pointing at the app that already runs; it never starts a second copy.
- CI turns all three on. A switch the project already has wins; add one only when there is none, in the test setup file, and say so in the report.

## 6. Hand over

Writing and running: `test-loop` (affected tests only), `backend-tests`, `api-tests`, `e2e-tests`. Coverage of the changed lines: `backend-tests` (`changed-coverage.mjs`).

## Report

At most 5 lines: the layout found, the level and path for each new test with the behaviour it proves, the switch to run it, and what is left untested on purpose.
