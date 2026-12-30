---
name: api-design
description: Designs an HTTP or GraphQL API before it is built, or reviews one that exists - resources and names, errors, paging, idempotent writes, versions - writes the contract as an OpenAPI document, and compares two versions of it, naming everything an older client would lose. Use for "/api-design", "$api-design", "design the endpoints", "review this OpenAPI file", "is this a breaking change", "how should this API paginate or report errors", "deprecate this endpoint". Not for writing the tests (api-tests).
license: MIT
compatibility: Requires Node.js 20+; git only for the comparison with an older commit.
metadata:
  title: API design and breaking changes
  category: quality
  tags: api, openapi, rest, contract, versioning
  stacks: backend
  version: 0.7.0
---

# API design

Project first: read `.skribly/project.json` and `.skribly/lessons.md` when they exist; their commands, conventions and lessons win over guesses. No profile: suggest the `project` skill once.

An API is a promise to people you cannot call. Decide it on paper, where a change costs a minute.

## 1. Who calls it, and for what

Name the callers (own web app, mobile app in the field, partners) and the 3 to 5 things they want to do, in their words. Read two existing endpoints first: their naming, error shape and paging win over the table below.

## 2. Decide

| Question | Default |
|---|---|
| address | nouns in the plural, `/orders/{id}/items`, at most two levels; an action that is no change of a field: `POST /orders/{id}/cancel` |
| list | an object with `data` and `next_cursor`, a limit with a maximum |
| errors | one shape everywhere (RFC 9457 `application/problem+json`), with a stable code and the field |
| a write that may be repeated | `Idempotency-Key`; money and mails always |
| money, time, ids | whole minor units plus currency; ISO 8601 with a zone; ids as strings |
| slow work | 202 with an address to ask |

Why, when to choose otherwise, and GraphQL: [reference/decisions.md](reference/decisions.md).

## 3. Write the contract

OpenAPI 3.1, in the repository, before the code: every operation with `operationId`, who may call it, its answers including 4xx, one example. Then `node scripts/openapi-review.mjs <spec>` (path relative to this file). Each hit: fix it, or write down why it stays.

## 4. Changing one that is in use

`node scripts/openapi-review.mjs <spec> --base <ref>` (or `--against <old file>`) lists what breaks a client: removed or renamed, newly required, narrowed, a new login. A breaking change is not merged on its own: add the new beside the old, move the callers, announce, remove. The steps, and changes that break without showing in the document: [reference/evolution.md](reference/evolution.md).

## Rules

- Show the design and wait for the OK before code. Never invent a caller's need: ask.
- The document and the server must agree: `api-tests` proves it. Tables behind it: `data-modeling`. A decision that is costly to change: `adr`.

## Report

```
callers: web app, partner import
operations: 6 (1 new, 1 changed) · contract: openapi.yaml · review: 0 high, 2 low kept (reasons)
breaking: none | <operation>: <what> -> <way out>
open: <question> - <who answers>
```
