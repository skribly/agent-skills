# pg-boss: rules

Generated from `rules/pg-boss/` by `agent-skills manifest --write`; change the rule files, not this one.

- **pg-boss/create-queue** (high, 10+): A pg-boss 10+ queue is created with `createQueue()` before anything is sent to it or worked from it. Fix: Call `await boss.createQueue(name, options)` once at startup or in a deploy step for every queue (and for its dead letter queue first), then send and work. [source](https://github.com/timgit/pg-boss/releases/tag/10.0.0)
- **pg-boss/error-listener** (high, 10+): A pg-boss instance has an `error` listener before `start()`. Fix: Call `boss.on('error', ...)` with the app's logger right after `new PgBoss(...)` and before `await boss.start()`. [source](https://pgboss.io/api/events)
- **pg-boss/handler-array** (high, 10+): A pg-boss 10+ `work()` handler takes an array of jobs, destructured as `([job])` for one at a time. Fix: Destructure the first job, `async ([job]) => ...`, or take `jobs` and handle the whole batch. [source](https://github.com/timgit/pg-boss/releases/tag/10.0.0)
- **pg-boss/idempotent-handlers** (high, 10+): Every pg-boss 10+ job handler is safe to run twice for the same job. Fix: Key the side effect on the job id or a business key (a unique constraint, `ON CONFLICT DO NOTHING`, the provider's idempotency key), or create the queue with `retryLimit: 0` when a repeat is never safe. [source](https://github.com/timgit/pg-boss/releases/tag/10.0.0)
