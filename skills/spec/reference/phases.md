# Phases and checks

## Contents

- What makes a phase
- What makes a check
- Contracts worth writing down
- A finished spec
- Hints of the script

## What makes a phase

A phase ends in a state you could ship or leave alone for a month. Order them so that the first one proves the risky part.

| The task | Phases that work |
| --- | --- |
| a new field from form to database | column and model (unused); server accepts and returns it; form shows it |
| replace a library | an interface around the old one; the new one behind it, tested; switch; delete the old one |
| a slow page | the measurement and its guard test (red); the fix (green); clean up |
| a bug across modules | the failing test; the fix; the other callers |
| a change of stored data | write both; backfill; read the new one; drop the old one, in a later release |

Not phases: "backend" and "frontend", "write tests" at the end, "refactor" with no reason in this task.

## What makes a check

Somebody who did not write the code runs it and knows the answer without asking.

| Weak | Strong |
| --- | --- |
| `works correctly` | `npm test -- export` -> 6 tests pass, among them "another customer's order is not in the file" |
| `page loads fast` | `npm run bench:orders` -> p95 under 300 ms with 10,000 orders |
| `UI looks good` | at 360 px the button is visible without scrolling, and Tab reaches it after the filter |
| `error handling done` | `curl -i .../export?from=x` -> 422 naming `from` |

At least one phase checks a refusal: no permission, wrong input, or the other service being down.

## Contracts worth writing down

Whatever two people, or two phases, must agree on: the request and its answers with codes, the column with its type and whether it may be empty, the event with its fields, the name of the setting with its default, what is logged. Also what stays as it is. A decision that is costly to change belongs in an `adr`.

## A finished spec

```
# Export my orders as CSV

Status: approved
Plan: .tasks/plans/order-export.md task 1
Source: request

## Goal

A signed-in customer downloads their own orders as a CSV file, so support no longer copies them by hand.

## Scope

- In: all orders of the signed-in customer, newest first; columns id, date, status, total, currency
- Out: a date filter, PDF, an export for staff

## Touches

- `src/orders.mjs`: a query for the orders of one customer
- `src/server.mjs`: the route
- `src/csv.mjs` (new): rows to CSV with quoting

## Contracts

GET /orders/export -> 200 `text/csv; charset=utf-8`, one header line; 401 without a session. A cell that starts with `=`, `+`, `-` or `@` gets a leading apostrophe, so a sheet does not run it.

## Phases

### Phase 1: rows to CSV

- [ ] quoting of commas, quotes and line breaks: `src/csv.mjs`
- [ ] cells a sheet would run: `src/csv.mjs`

Check: `npm test -- csv` -> 5 tests pass, among them "a formula is not run"

### Phase 2: the route

- [ ] the query and the route: `src/orders.mjs`, `src/server.mjs`

Check: `npm test -- export` -> the file holds only the customer's own orders, and no session answers 401

## Done when

- [ ] a customer opens the file in a spreadsheet and sees every own order once

## Risks

- very many orders: the task export-large streams the file; until then the route stops at 10,000 rows and says so

## Questions

- none
```

```
$ node scripts/spec.mjs check export-one
ok: .tasks/specs/SPEC-export-one.md (approved, 2 phase(s), each with a check)
```

## Hints of the script

`problem:` fails the check. `hint:` does not: it marks what a reader would ask about. The same spec with a vague check and an invented path:

```
hint: Phase 2: the route: "works correctly" names no command and nothing a person can see
hint: Touches: src/services/orderService.mjs does not exist; mark a new file (new) and a guess (?)
ok: .tasks/specs/SPEC-vague.md (draft, 2 phase(s), each with a check)
```
