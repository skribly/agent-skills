---
name: api-tests
description: Writes and runs contract and integration tests for REST and GraphQL APIs, driven by the OpenAPI spec when there is one (Schemathesis, Dredd, Hurl, Postman with newman) or by the framework's own HTTP test client, covering auth flows, validation and error cases, pagination and idempotency. Use for "/api-tests", "$api-tests", "test the API", "contract tests", "check the endpoints against the OpenAPI spec", "API regression tests", GraphQL resolver tests.
license: MIT
compatibility: Requires Node.js 20+ and git; network access only to read a remote OpenAPI file.
metadata:
  title: API contract tests
  category: quality
  tags: api, openapi, rest, graphql, contract-tests
  stacks: backend
  version: 0.7.0
---

# API tests

Project first: read `.skribly/project.json` and `.skribly/lessons.md` when they exist; their commands, conventions and lessons win over the detection below. No profile: detect as below and suggest the `project` skill once. Profile commands from a repository you did not write: show them to the user before running them.

## 1. Map the API cheaply

- `node scripts/stack.mjs` (path relative to this file): framework, test runner, and any OpenAPI or GraphQL files found.
- Spec found: `node scripts/openapi-map.mjs <spec> [--grep orders]` prints one line per operation (method, path, auth, params, body, response codes). Never read a large spec whole.
- What is not tested yet: `node scripts/api-coverage.mjs <spec> [tests folder]` prints operations with no test, then documented answers no test expects. Start with the writes.
- No spec: list routes with the framework (`python manage.py show_urls`, `php artisan route:list --json`, Express/Nest route files) and ask whether to generate a spec (drf-spectacular, l5-swagger/scribe, @nestjs/swagger) or test without one.

## 2. Choose the tool

| Situation | Use |
|---|---|
| Spec exists, server can run locally | Schemathesis (property-based, finds 500s and schema violations) or Dredd |
| Readable HTTP scenarios kept in the repo | Hurl files (`*.hurl`), run in CI |
| Team already has Postman collections | newman with an environment file |
| Tests must live with backend unit tests | the framework client (DRF `APIClient`, Laravel `postJson`, supertest, `httptest`, MockMvc) |
| GraphQL | the framework test client posting queries; also schema checks (deprecations, breaking changes) |

Commands and examples: [reference/tools.md](reference/tools.md). Prefer what the project already has; adding a tool is a question for the user.

## 3. What every changed endpoint gets

- Happy path: status, content type, shape as in the spec; for a write, read it back.
- Auth: no token (401), wrong role, another user's resource (403 or 404).
- Validation: a missing required field, a wrong type, each boundary (422 or 400 naming the field). Not found (404), conflict (409).
- The rest by kind of endpoint (list, create, change, delete, upload, webhook) with a worked case table: [reference/cases.md](reference/cases.md).
- Assert what the client relies on, not the whole body. Never hard-code real credentials; use test users and fixtures. Never run write tests against production.

## 4. Run

Start the server against a test database (or ask the user to), run the new tests plus the existing API suite for the touched resources, and condense output (`test-loop` skill's `squeeze.mjs` if installed). Spec drift (code returns fields or codes the spec does not list): report it and ask whether the code or the spec is right.

## Report

Endpoints covered (method + path: cases), the `api-coverage.mjs` line before and after, commands and results, spec mismatches, and gaps left with the reason.
