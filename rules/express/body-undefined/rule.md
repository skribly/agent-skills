---
id: express/body-undefined
title: "A route that reads `req.body` has a body parser registered before it."
severity: medium
versions: "5+"
applies: "*.js, *.mjs, *.cjs, *.ts"
review-only: "Whether a parser is registered before a route depends on the order of calls across files."
skill: framework-guide
source: "Express, migrating to Express 5"
url: https://expressjs.com/en/guide/migrating-5.html
since: 0.3.0
---

## Why

In Express 5 `req.body` is `undefined` until a parser runs, so code that reads a property throws.

## Fix

Register `express.json()` or `express.urlencoded()` for the routes that read the body.

## Examples

```js
// bad
app.post('/users', (req, res) => create(req.body.name))
// good
app.use(express.json())
app.post('/users', (req, res) => create(req.body.name))
```
