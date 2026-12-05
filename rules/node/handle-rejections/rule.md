---
id: node/handle-rejections
title: "Every promise is awaited or has a `.catch()`, because an unhandled rejection ends the process."
severity: high
applies: "*.js, *.mjs, *.cjs, *.ts"
review-only: "Whether a promise is awaited or caught depends on the code around the call."
skill: backend-tests
source: "Node.js, the --unhandled-rejections flag"
url: https://nodejs.org/api/cli.html#--unhandled-rejectionsmode
since: 0.3.0
---

## Why

Since Node.js 15 the default mode is `throw`: a rejected promise that nobody handles is raised as an uncaught exception and the process exits.

## Fix

`await` the promise inside a `try`, return it to a caller that does, or add `.catch()` that logs and answers. Fire-and-forget work gets its own `.catch()`.

## Examples

```js
// bad
sendWelcomeMail(user)
// good
sendWelcomeMail(user).catch((err) => log.error({ err }, 'welcome mail failed'))
```
