# Cases by kind of endpoint

Take the rows for the endpoint at hand, drop what cannot happen, and write the rest as one table before writing code. One test per row.

## Contents

- Every endpoint
- List, create, change, delete
- Upload, webhook in, long job
- What to assert
- A worked table

## Every endpoint

No token; a token of a disabled or deleted user; the right role but another customer's object; an unknown id; an id of the wrong type; the method that is not allowed; a body that is not JSON; the wrong content type.

## List

- empty; one page exactly full; the last page; a page after the end
- limit 0, -1, above the maximum, text
- walk all pages while a row is inserted: nothing twice, nothing missing (a cursor passes, an offset does not)
- each filter alone, two together, an unknown filter: refused or ignored, as documented
- a sort by a column with equal values: the same order on every call
- only the caller's own rows, also in the total

## Create

- the smallest valid body, then the full one; read it back
- each required field missing; each limit at, below and above
- fields the client must not set (`id`, `role`, `owner`, `price`): ignored or refused, never stored
- the same request twice, with and without an idempotency key; two at the same moment
- text with accents, emoji, markup and a very long word comes back unchanged

## Change

- PATCH with one field leaves the others alone; `null` and a missing field are different
- PUT twice gives the same state
- a change based on an old version: refused (409 or 412), if the API promises that
- a forbidden change of state (cancel what has been shipped)

## Delete

- then GET gives 404; deleting again gives 404 or 204, as documented
- an object others point to: refused or cascaded, as documented
- what stays behind: files, search index, sessions

## Upload

- empty, at the limit, one byte over; the wrong type with the right extension
- a file name with `../`, spaces or accents; the same name twice

## Webhook in

- a wrong signature, an old timestamp, the same delivery twice, deliveries out of order
- an unknown event type is accepted and ignored
- the answer comes before the slow work starts

## Long job

- 202 with a place to ask; the state while it runs, when it is done, when it failed; an id of somebody else's job

## What to assert

The code, the content type, the fields the client uses, and the state afterwards. Not the whole body: every new field would break the test. For errors: the code and the machine-readable part, not the sentence. Never the exact time or id: assert the shape.

## A worked table

```
$ node scripts/api-coverage.mjs openapi.yaml test
api-coverage: 0 of 3 operation(s) appear in 1 test file(s)
no test:
  GET    /orders  (public; documented 200)
  POST   /orders  (public; documented 201, 422)
  GET    /orders/{id}  (public; documented 200, 404)
```

`POST /orders` is a write and public in the document, so it comes first:

| # | Case | Expect |
| --- | --- | --- |
| 1 | two items | 201, `total` is their sum, GET returns the same order |
| 2 | `items` missing | 422 naming `items` |
| 3 | `items` empty | 422 (question for the user: or an order of 0?) |
| 4 | quantity 0, -1, 1.5 | 422 |
| 5 | `total` sent by the client | ignored: the stored total is computed |
| 6 | the same request twice | two orders today: documented nowhere, so it goes in the report |
