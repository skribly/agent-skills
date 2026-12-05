---
id: pg-boss/idempotent-handlers
title: "Every pg-boss 10+ job handler is safe to run twice for the same job."
severity: high
versions: "10+"
applies: "*.ts, *.js, *.mjs, *.cjs"
review-only: "Whether a side effect is guarded depends on the code it calls, which no line of the handler shows."
skill: framework-guide
source: "pg-boss 10.0.0 release notes"
url: https://github.com/timgit/pg-boss/releases/tag/10.0.0
since: 0.4.0
---

## Why

Since 10 retries are on by default (two of them), and a job also runs again after it expires or its worker dies, so a handler that charges, emails or inserts without a guard does it twice.

## Fix

Key the side effect on the job id or a business key (a unique constraint, `ON CONFLICT DO NOTHING`, the provider's idempotency key), or create the queue with `retryLimit: 0` when a repeat is never safe.

## Examples

```ts
// bad
await boss.work('charge', async ([job]) => stripe.charges.create(job.data))
// good
await boss.work('charge', async ([job]) =>
  stripe.charges.create(job.data, { idempotencyKey: job.id }))
```
