---
id: hono/handlers-after-path
title: "Hono handlers are written right after the route path, not as separate controller functions typed with `Context`."
severity: low
versions: "4+"
applies: "*.ts, *.tsx, *.js, *.mjs"
check: '^\s*(export\s+)?const\s+\w+\s*=\s*(async\s*)?\(\s*c\s*:\s*Context\s*\)'
check-if: '\bfrom\s+["'']hono'
skill: framework-guide
source: "Hono, best practices"
url: https://hono.dev/docs/guides/best-practices
since: 0.4.0
---

## Why

A handler declared on its own as `(c: Context) => ...` loses what Hono infers from the route, so path parameters, validated input and the RPC client types become `any` or need hand-written generics.

## Fix

Pass the handler inline to `app.get(path, ...)`; when one must live apart, build it with `createFactory().createHandlers()` from `hono/factory`, and split a large app with `app.route()`.

## Examples

```ts
// bad
const showBook = (c: Context) => c.json(c.req.param('id'))
app.get('/books/:id', showBook)
// good
app.get('/books/:id', (c) => c.json(c.req.param('id')))
```
