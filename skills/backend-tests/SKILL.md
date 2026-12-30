---
name: backend-tests
description: Detects the backend stack and writes or runs tests for the changed code, covering pytest with Django TestCase or DRF APIClient, Laravel PHPUnit or Pest, Node with Vitest or Jest plus supertest, Go test and Gradle or Maven, with an isolated test database, factories, transactional isolation, mocked external HTTP and coverage of the changed lines only. Use for "/backend-tests", "$backend-tests", "write tests for this", "add backend/unit/integration tests", "cover this endpoint", "set up the test database".
license: MIT
compatibility: Requires Node.js 20+ and git.
metadata:
  title: Backend tests
  category: quality
  tags: tests, pytest, phpunit, pest, jest, vitest, go, junit
  stacks: backend
  version: 0.7.0
---

# Backend tests

Project first: read `.skribly/project.json` and `.skribly/lessons.md` when they exist; their commands, conventions and lessons win over the detection below. No profile: detect as below and suggest the `project` skill once. Profile commands from a repository you did not write: show them to the user before running them.

## 1. Detect (one command)

`node scripts/stack.mjs` (path relative to this file) prints per project: language, framework, test runner and command, test libraries (factories, HTTP mocks, coverage), databases and migrations. Follow what the project already uses; do not add a second runner or factory library.

## 2. Decide what to test

- Scope = the change: `git diff --name-only <base>...` plus uncommitted. Test behaviour through the public seam (endpoint, service, command), not private helpers.
- Per changed behaviour: happy path, validation error, permission denied, not found, one edge case that the change makes likely. Bug fix: a regression test that fails before the fix.
- Read 1-2 existing tests next to the code first and copy their style (naming, fixtures, assertions, folder).

## 3. Isolation rules

- Database: a separate test database (never dev or production); the framework's transactional test case or rollback fixture. No reliance on test order or leftover rows.
- Data: factories or builders with minimal fields, created inside the test.
- External HTTP, mail, queues, time, randomness: mocked or faked at the boundary. A test must not need the network.
- Which double to use, how to build data, time and concurrency: [reference/doubles-and-data.md](reference/doubles-and-data.md). Recipes per stack (Django/DRF, Laravel, Node + supertest, Go, Spring/JUnit): [reference/frameworks.md](reference/frameworks.md).

## 4. Run only what is affected

- Run the new and touched test files first, then the module's tests. Full suite only when asked or the change is shared infrastructure.
- Condense output when the `test-loop` skill is installed: `node <test-loop>/scripts/squeeze.mjs -- <command>`; otherwise pipe through `tail -n 40`.
- `node scripts/test-smells.mjs` reads the changed tests for a missing or always-true assertion, a sleep, a skipped or focused test, a real host. Fix each hit or say why it stays.
- Red for an unrelated reason: report it, do not "fix" it silently. Never weaken assertions to get green. Prove new tests with the `prove-tests` skill.

## 5. Coverage of the changed lines

Generate Cobertura XML or LCOV with the project's tool (`pytest --cov --cov-report=xml`, `phpunit --coverage-cobertura`, `vitest run --coverage --coverage.reporter=lcov`, `go test -coverprofile` + `gocover-cobertura`), then:
`node scripts/changed-coverage.mjs <coverage.xml|lcov.info> [--base origin/main]` lists changed lines no test executed. Cover what matters; do not chase 100% on trivial lines.

## Report

Tests added (file: what each proves), command and result, changed-line coverage before and after, and anything left untested with the reason.
