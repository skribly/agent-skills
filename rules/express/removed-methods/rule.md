---
id: express/removed-methods
title: "Express 5 code uses `app.delete()`, `req.params`, `res.sendStatus()` and `res.status().json()`."
severity: high
versions: "5+"
applies: "*.js, *.mjs, *.cjs, *.ts"
check: '\bapp\.del\(|\breq\.param\(|\bres\.send\(\s*\d{3}\s*\)|\bres\.(json|send)\(\s*\d{3}\s*,|\bres\.(json|send)\([^()]*,\s*\d{3}\s*\)'
check-if: '\bfrom\s+["'']express["'']|\brequire\(\s*["'']express["'']\s*\)'
skill: framework-guide
source: "Express, migrating to Express 5"
url: https://expressjs.com/en/guide/migrating-5.html
since: 0.3.0
---

## Why

`app.del()`, `req.param()`, `res.send(status)` and `res.json(obj, status)` are removed in Express 5.

## Fix

`app.del()` becomes `app.delete()`, `req.param(name)` becomes `req.params`, `req.body` or `req.query` (whichever holds it), `res.send(status)` becomes `res.sendStatus(status)` and `res.json(obj, status)` becomes `res.status(status).json(obj)`.

## Examples

```js
// bad
res.json(user, 201)
// good
res.status(201).json(user)
```
