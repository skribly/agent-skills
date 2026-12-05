---
id: pg-boss/error-listener
title: "A pg-boss instance has an `error` listener before `start()`."
severity: high
versions: "10+"
applies: "*.ts, *.js, *.mjs, *.cjs"
review-only: "The bad case is a missing listener, which no line shows."
skill: framework-guide
source: "pg-boss, events"
url: https://pgboss.io/api/events
since: 0.4.0
---

## Why

pg-boss raises `error` from background work such as maintenance and scheduling; Node throws an `error` event that has no listener, which ends the process.

## Fix

Call `boss.on('error', ...)` with the app's logger right after `new PgBoss(...)` and before `await boss.start()`.

## Examples

```ts
// bad
const boss = new PgBoss(process.env.DATABASE_URL)
await boss.start()
// good
const boss = new PgBoss(process.env.DATABASE_URL)
boss.on('error', (error) => logger.error(error))
await boss.start()
```
