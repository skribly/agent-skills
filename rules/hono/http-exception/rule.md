---
id: hono/http-exception
title: "Expected HTTP errors are thrown as `HTTPException` and turned into responses in one `app.onError` handler."
severity: medium
versions: "4+"
applies: "*.ts, *.tsx, *.js, *.mjs"
review-only: "Whether an error is expected or a bug is a judgement about the code path, not a line pattern."
skill: framework-guide
source: "Hono, HTTPException"
url: https://hono.dev/docs/api/exception
since: 0.4.0
---

## Why

A plain `Error` thrown from a handler becomes a bare 500, and responses built in many places drift apart; `HTTPException` carries the status, a message or a whole response and an optional `cause`.

## Fix

Throw `new HTTPException(status, { message, cause })`; in `app.onError` return `err.getResponse()` for it (copy any headers set on the context, which it does not see) and log anything else before a generic 500.

## Examples

```ts
// bad
app.get('/me', (c) => {
  if (!c.get('user')) throw new Error('no user')
})
// good
app.get('/me', (c) => {
  if (!c.get('user')) throw new HTTPException(401, { message: 'Sign in first' })
})
app.onError((err, c) => (err instanceof HTTPException ? err.getResponse() : c.text('Internal error', 500)))
```
