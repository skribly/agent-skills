# From symptom to first test

Open this when the error does not point at its cause. Find the row, run the test in the third column, and only then form a hypothesis. A row is where to look first, not the answer.

## Contents

- Wrong result, no error
- Error or crash
- Works there, fails here
- Slow, stuck or growing
- Where to put the log

## Wrong result, no error

| Symptom | Usual causes | Cheapest test |
| --- | --- | --- |
| off by one item, day or cent | an inclusive bound, a time zone at midnight, rounding per line instead of on the sum | the smallest input that is off; then the same input at the boundary, one below and one above |
| right on the first call, wrong later | shared mutable state, a cache key that misses a parameter, a default argument that is mutated | call twice in one process with different inputs; swap the order |
| old data shows | a cache, a replica that lags, a build or service worker that was not refreshed | read the source of truth directly at the same moment |
| duplicates | a retry without idempotency, a join that multiplies rows, two listeners registered | count the rows per key; log the id of each delivery |
| some rows missing | an inner join, a filter on NULL, a page boundary with an unstable sort | the query without its last join or filter, counts side by side |
| the change has no effect | another file is loaded, an old build, the branch is not taken, a setting overrides it | make the line fail on purpose; no failure means it does not run |

## Error or crash

| Symptom | Usual causes | Cheapest test |
| --- | --- | --- |
| undefined or null access | the value was never there, arrives later, or has another name | log the whole object one step before the access |
| an error far from its origin | the bad value was stored earlier | log where it is written, not where it is read |
| "connection refused", "ECONNRESET", a timeout | wrong host inside a container, the service is not ready, a pool is empty | the same address from the same machine or container with a plain client |
| works in a debugger, not without | a race | add load, not sleep: `node scripts/flaky.mjs` |
| only the first error is useful | later ones are consequences | read the log from the top; fix only the first |

## Works there, fails here

Compare in this order, and stop at the first difference that matters: the commit (`git rev-parse HEAD` on both), the lock file, the runtime version, environment variables (names and which are set, never their values in a report), the data, locale and time zone, file-name case (macOS and Windows forgive it, Linux does not), the user the process runs as.

## Slow, stuck or growing

| Symptom | Cheapest test |
| --- | --- |
| slow under data | the same call with 10 and with 1000 rows: a straight line is a query per row; see the `perf-backend` skill |
| stuck | a thread or stack dump of the live process before a restart destroys the evidence |
| memory grows | two heap snapshots with the same work between them, compare what was added |
| slow only sometimes | log the wait separately from the work: queue, lock, pool, garbage collection |

## Where to put the log

One log at each boundary the value crosses (request in, service in, query out, response out), each with the value and its type. One run then says between which two boundaries it goes wrong: look only there, and halve again. Remove the logs before the fix is committed; a log that should stay belongs to the `observability` skill.
