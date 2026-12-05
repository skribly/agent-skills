---
id: express/async-errors
title: "Express 5 handlers let a rejected promise reach the error middleware without wrappers."
severity: medium
versions: "5+"
applies: "*.js, *.mjs, *.cjs, *.ts"
check: '\bcatch\s*\(\s*\w+\s*\)\s*\{\s*next\(\s*\w+\s*\)\s*;?\s*\}'
check-if: '\bfrom\s+["'']express["'']|\brequire\(\s*["'']express["'']\s*\)'
skill: framework-guide
source: "Express, migrating to Express 5"
url: https://expressjs.com/en/guide/migrating-5.html
since: 0.3.0
---

## Why

Express 5 forwards a rejected promise from a handler to the error middleware itself.

## Fix

Drop `express-async-errors` and try/catch blocks that only call `next(err)`.

## Examples

```js
// bad
app.get('/', async (req, res, next) => { try { res.json(await load()) } catch (e) { next(e) } })
// good
app.get('/', async (req, res) => res.json(await load()))
```
