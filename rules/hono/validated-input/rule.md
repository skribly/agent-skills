---
id: hono/validated-input
title: "A Hono route reads request data through a validator middleware and `c.req.valid()`, not by parsing the raw body."
severity: medium
versions: "4+"
applies: "*.ts, *.tsx, *.js, *.mjs"
review-only: "Reading the raw body is right in a webhook that checks a signature first; only the route tells."
skill: framework-guide
source: "Hono, validation"
url: https://hono.dev/docs/guides/validation
since: 0.4.0
---

## Why

Data read with `c.req.json()` or `c.req.query()` reaches the handler unchecked and untyped; the validator rejects a bad request before the handler runs and gives the handler and the RPC client the checked type.

## Fix

Add `validator()` from `hono/validator` or a schema middleware (`@hono/zod-validator`, `@hono/standard-validator`) for each target (`json`, `form`, `query`, `param`, `header`, `cookie`) and read `c.req.valid(target)`. Tests send the matching `Content-Type`, or the body arrives as `{}`.

## Examples

```ts
// bad
app.post('/posts', async (c) => {
  const body = await c.req.json()
  return c.json(await createPost(body), 201)
})
// good
app.post('/posts', zValidator('json', postSchema), async (c) => {
  return c.json(await createPost(c.req.valid('json')), 201)
})
```
