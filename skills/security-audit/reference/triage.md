# From a hit to a finding

`code-patterns.mjs` prints places to read. Most are fine. A finding needs a path: who sends what, through which lines, and what happens.

## Contents

- Follow the value
- Decide
- Severity
- What makes a hit harmless, per rule
- A worked example

## Follow the value

1. **Back to the source.** Where is the value born? The request, a file somebody uploads, a webhook, a message, another service, and also the database when a user wrote it there earlier (stored attacks). A constant, a number the program made, an administrator's setting: usually stop here.
2. **On the way.** Is it checked by something that really narrows it (an allow list, a parsed number, a UUID)? A deny list, a length limit or a trim does not count.
3. **Forward to the harm.** What does the last line do with it, with whose rights?
4. **The guard you did not see.** The framework, a middleware, the type system, a policy. Name the file and line; "the framework probably does that" is not an answer.

## Decide

| Source | Narrowed on the way | Result |
| --- | --- | --- |
| outside | no | a finding; write the request that shows it, do not send it to a system you do not own |
| outside | only partly (deny list, on the client) | a finding |
| inside, by a trusted role | no | `low`: the next caller may be a stranger; say so |
| a constant | - | drop it |
| cannot tell | - | `(?)`, with the one question that would settle it |

## Severity

| | Anybody | A signed-in user | Staff |
| --- | --- | --- | --- |
| runs code, all data, takes over an account | critical | critical | high |
| another customer's data, changes money | critical | high | medium |
| one user's session, after a click | high | medium | low |
| tells more than it should (versions, whether an account exists) | low | low | info |

One step lower when it needs a rare setting or a guess that is hard to make; never lower because "nobody would try that".

## What makes a hit harmless, per rule

| Rule | Harmless when | Not enough |
| --- | --- | --- |
| sql-injection | the text part is a constant or comes from an allow list of columns, the values are bound | quoting by hand |
| command-injection | an argument list without a shell, and the value cannot start with `-` | escaping quotes |
| xss | the value is a constant, or a maintained sanitizer ran right before the output | encoding when it was saved |
| path-traversal | resolved, then checked to lie under the folder; or an id looked up in a table | removing `../` once |
| ssrf | an allow list of hosts, checked after resolving and on every redirect | a check of the text of the address |
| open-redirect | a relative path that starts with one `/`, or an allow list | "contains our domain" |
| deserialization | the data was signed by us and the signature checked first | it comes from our cookie |
| mass-assignment | an explicit list of accepted fields | hiding the field in the form |
| weak-random | not a secret (a color, a test) | "it is only used once" |
| route-without-check | public on purpose, or guarded for the whole group: name the line | a hidden address |

## A worked example

```
$ node scripts/code-patterns.mjs --all
code-patterns: 4 file(s) [all], 2 place(s) to read, 1 with request data on the line
route-without-check (CWE-862, medium): a writing route with no access check in sight: is it applied to the whole group?
  ! src/server.mjs:4  app.post('/orders', (req, res) => {
sql-injection (CWE-89, high): SQL built from text: bind the values as parameters
    src/orders.mjs:6  return db.query(`SELECT * FROM orders WHERE id = ${id}`);
```

`src/orders.mjs:6`. Back: `id` is a parameter of `find`; `git grep -nw find` leads to `src/server.mjs:3`, where it is `req.params.id`, straight from the address. Narrowed: no. Forward: the text of a query with the rights of the application. The script had no `!` on this line because the request is named in another file: that is why the hits without a mark are read too.

`src/server.mjs:4`. No middleware in this file or where `routes` is called: a guest may create orders. Whether that is meant is a question for the owner.

| Sev | Where | Issue | Evidence | Fix |
| --- | --- | --- | --- | --- |
| critical | src/orders.mjs:6 | SQL injection, CWE-89 | `req.params.id` (src/server.mjs:3) reaches the text of the query unchanged; anybody can read every table | bind it: `db.query('SELECT ... WHERE id = $1', [id])`, and parse it as a number at the route |
| medium (?) | src/server.mjs:4 | an order without signing in, CWE-862 | no check on the route or on its group | confirm that guests may order; else the check used by the other routes |
