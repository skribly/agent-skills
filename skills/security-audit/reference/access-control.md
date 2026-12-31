# Access control, by eye

The most common serious hole and the one no pattern finds: the code is correct, a line is missing.

## 1. Make the table

List the routes, commands, jobs and server actions in scope (the framework's own list: `route:list`, `show_urls`, the router file) and fill in one row each:

| Route | Who may | Check on the role | Check on the object | Where |
| --- | --- | --- | --- | --- |
| GET /orders/:id | its owner, staff | session | `order.customerId === user.id` | src/orders.ts:22 |
| POST /orders/:id/refund | staff | **none** | - | src/refund.ts:9 |

An empty cell is a finding or a question. For a diff, fill in only the new and changed rows, and compare with their neighbours.

## 2. Questions per row

- Is the check on the server? A hidden button is not a check.
- On the object as well as on the role: may customer A name the id of customer B? In the path, the query, the body and in a list of ids?
- The same for every verb: read is guarded, is the change, the export, the attachment, the search?
- Does the check come before the work, and does an error in the check refuse?
- Several tenants: is the tenant part of the query, or added by hand in each place where one can forget it?
- Who can change the role, the owner or the tenant of an object, also through a field sent along with the form?
- Ways around: the old version of the API, GraphQL, a websocket, a webhook, a signed link, a file address, the search index, the cache.

## 3. Sessions

- A new session id after signing in; ended on the server when signing out; all of them ended when the password changes.
- Cookies: HttpOnly, Secure, SameSite. A change by cookie needs protection against CSRF.
- Tokens: the algorithm is fixed, issuer, audience and expiry are checked, they can be withdrawn.
- Password reset: random, single use, short, stored hashed, and the answer is the same for an unknown address.
- A limit on attempts per account and per address.

## 4. Prove it

One test per guarded row with two customers: B asks for the object of A and gets 403 or 404, and the object is unchanged. Take the cases from the `api-tests` skill. Test only systems you may test: a local one, or a staging one with the owner's word.
