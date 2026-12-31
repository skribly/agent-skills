# Users a name search does not find

`surface.mjs` and `git grep` see names. Before you write "0 uses", go through this list for the thing that changed.

| Changed | Who may rely on it unseen | How to look |
| --- | --- | --- |
| a function or class | a name built from a string, reflection, a container that wires by name, a template, a re-export under another name | grep for parts of the name and for the module path; the container's and router's own listing command |
| a route or its answer | mobile apps and other clients in the field, webhooks of others, a cached page, a monitoring probe | access logs by user agent; the published API document (`openapi-review.mjs` of `api-design`) |
| a column or its meaning | reports, exports, triggers, views, a job in another repository, the old version during a deploy | the database's own catalogue of views, triggers and constraints; the `db-migrations` skill |
| an event or queue message | messages already in the queue, consumers deployed on another day | keep reading the old shape for as long as a message can live |
| an environment variable or a default | the deploy scripts, the compose file, another person's machine, a scheduled task | grep outside the source folder; ask who owns the servers |
| a cache key or a cookie | entries written by the old version | a new key name instead of a new meaning |
| a CSS class or token | tests, analytics, e-mail templates, embedded widgets | grep in specs and templates, not only in styles |
| an error text or a log line | an alert, a dashboard, a test that matches it | grep in the monitoring configuration |
| a sort order or the time something takes | everybody who never wrote it down | run the callers' tests with the order reversed |

## Prove the one fact

| The fact | A proof |
| --- | --- |
| no caller passes null | make the function throw on null and run the whole suite |
| the column is never empty | a count on data that looks like production |
| the old client still works | the old client's test suite against the new server |
| nobody uses the route | the access log of a full business cycle, not of one day |
| the order does not matter | shuffle it in a test |

A fact that cannot be proved now is written in the report as an assumption, with what would go wrong and how to notice.

## A worked example

```
$ node scripts/surface.mjs --base main
surface: 2 changed code file(s) against main: 1 removed, 1 changed, 0 moved, 0 added
removed value discount  src/orders.mjs:4  uses elsewhere: 1 (test/orders.test.mjs:11)
changed function total  src/orders.mjs:1  (items) -> (items, currency)  uses elsewhere: 8 + 2 in files that are not code (src/mail/receipt.mjs:1, src/mail/receipt.mjs:2, src/server.mjs:1, src/server.mjs:6, test/orders.test.mjs:3, ...)
```

- `discount` is gone and one test still names it: a skipped one, so no run went red. Delete the test with the function, or keep both.
- `total` got a parameter. The script compares signatures, not results: opening the first user shows that `receipt` prints the returned value, which is an object now. That is the finding.
- "+ 2 in files that are not code" are a column and an API field with the same name, not users.
