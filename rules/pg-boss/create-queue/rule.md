---
id: pg-boss/create-queue
title: "A pg-boss 10+ queue is created with `createQueue()` before anything is sent to it or worked from it."
severity: high
versions: "10+"
applies: "*.ts, *.js, *.mjs, *.cjs"
review-only: "Queues are often created in another file or a deploy step, so a send without a nearby createQueue proves nothing."
skill: framework-guide
source: "pg-boss 10.0.0 release notes"
url: https://github.com/timgit/pg-boss/releases/tag/10.0.0
since: 0.4.0
---

## Why

Since 10 every queue is its own partition with its own policy, retry and retention settings, and `send()` or an SQL insert into a queue that was never created fails.

## Fix

Call `await boss.createQueue(name, options)` once at startup or in a deploy step for every queue (and for its dead letter queue first), then send and work.

## Examples

```ts
// bad
await boss.start()
await boss.send('email-welcome', { userId })
// good
await boss.start()
await boss.createQueue('email-welcome')
await boss.send('email-welcome', { userId })
```
