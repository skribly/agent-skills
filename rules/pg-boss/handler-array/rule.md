---
id: pg-boss/handler-array
title: "A pg-boss 10+ `work()` handler takes an array of jobs, destructured as `([job])` for one at a time."
severity: high
versions: "10+"
applies: "*.ts, *.js, *.mjs, *.cjs"
check: '\.work\([^)]*,\s*(async\s*)?\(?\s*job\s*\)?\s*=>'
check-if: 'pg-boss'
skill: framework-guide
source: "pg-boss 10.0.0 release notes"
url: https://github.com/timgit/pg-boss/releases/tag/10.0.0
since: 0.4.0
---

## Why

Since 10 the handler always receives an array, even with `batchSize` 1, so a handler written for one job reads `job.data` of an array and gets `undefined`.

## Fix

Destructure the first job, `async ([job]) => ...`, or take `jobs` and handle the whole batch.

## Examples

```ts
// bad
await boss.work('email-welcome', async (job) => send(job.data))
// good
await boss.work('email-welcome', async ([job]) => send(job.data))
```
