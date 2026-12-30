# API decisions, with the reasons

## Contents

- Resources and actions
- Lists: paging, filters, sorting
- Errors
- Writes that may be repeated
- Two people change the same thing
- Values
- Versions
- Slow work and events
- GraphQL
- A review of a small document

## Resources and actions

- Name what the caller knows, not the table. `GET /orders/{id}` may join four tables; no caller should have to know.
- PUT replaces, PATCH changes the named fields (`null` clears, a missing field stays), POST creates or acts, DELETE may be repeated.
- An action with rules of its own (`cancel`, `approve`) is a POST under the resource. `PATCH {"status": "cancelled"}` hides the rules in a field.
- Several things at once: decide whether all succeed or none, or answer per item. Say it in the document.
- 401 not signed in, 403 signed in and not allowed, 404 when even the existence is private, 409 a conflict with the state, 422 understood and not valid, 429 too many with `Retry-After`.

## Lists: paging, filters, sorting

| | Cursor | Page number |
| --- | --- | --- |
| data that grows while one reads | nothing twice, nothing missing | rows shift |
| deep pages | as fast as the first | slower with each page |
| "go to page 7", a total | no | yes |

Default: cursor. A cursor is opaque to the caller; inside are the sort value and the id, so equal values keep an order. A total is a second, often slower query: only when asked for. Filters are named fields (`status=open`), and an unknown one is refused, because a typo would otherwise return everything.

## Errors

```json
{
  "type": "https://example.com/errors/validation",
  "title": "The order is not valid",
  "status": 422,
  "code": "validation_failed",
  "errors": [{ "field": "items[0].qty", "code": "min", "message": "must be at least 1" }],
  "request_id": "01J9..."
}
```

Programs read `code`, people read `title`, support asks for `request_id`. All fields that are wrong in one answer, not one per attempt. No stack trace, no query, no inner host name.

## Writes that may be repeated

The network fails after the server has done the work, and the caller tries again. The caller sends `Idempotency-Key: <uuid>`; the server stores the key with a hash of the body and the answer, in the transaction of the work itself. The same key and body gets the stored answer; the same key with another body gets 422; still running gets 409. Keys live at least a day.

## Two people change the same thing

`ETag` on GET, `If-Match` on the change, 412 when it has moved on. Without it the last one wins, silently: fine for a draft, not for a price.

## Values

- Ids as strings, also when they are numbers: 64 bits do not fit into a JavaScript number.
- Money: `{"amount": 1299, "currency": "EUR"}` in minor units. A percentage or rate as a decimal string.
- Time: `2026-05-04T14:32:00Z`. A birthday is a date without a time; an appointment needs the name of its zone.
- Enums grow. Write into the document that callers must accept a value they do not know.
- `null`, missing and empty mean different things, or the document says that they do not.

## Versions

One version, changed only by adding, lasts longest. A second one (`/v2`) is a second product that is maintained for years: only when the meaning of the whole thing changes.

## Slow work and events

- Over a few seconds: 202 with `Location: /exports/{id}`, a state there, and the result or the error at the end.
- Webhooks out: signed over the body and a timestamp, with an event id, delivered at least once and in no promised order; retried with growing pauses; the receiver can ask for the current state.

## GraphQL

- Name fields for the screen, not for the table; everything that can fail by itself may be null.
- Failures the user can correct are part of the payload type, not of `errors`.
- Limits on depth, cost and page size before it is public; a batch loader per request against a query per row.
- No versions: add a field, mark the old one `@deprecated(reason: ...)`, watch its use, remove it.

## A review of a small document

```
$ node scripts/openapi-review.mjs openapi.yaml
design: 3 operation(s), 5 finding(s)
medium  GET /orders  bare-array  the answer is an array: wrap it in an object, or nothing (a cursor, a total) can ever be added
medium  GET /orders  unbounded-list  a list with no limit parameter: page it before it has a million rows
medium  GET /orders  money-as-float  total is a number: send whole minor units (integer) or a decimal string, with the currency
medium  POST /orders  open-write  a write anyone may call: is that meant?
low     GET /orders  no-operation-id  generated clients need a stable operationId
```

`bare-array` and `unbounded-list` are one fix: `{"data": [...], "next_cursor": "..."}` with `limit` (default 20, at most 100). It is free today and breaks every client next year. `open-write` is a question for the owner: may a guest order?
