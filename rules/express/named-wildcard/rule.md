---
id: express/named-wildcard
title: "An Express 5 route names its wildcard and writes an optional part in braces."
severity: high
versions: "5+"
applies: "*.js, *.mjs, *.cjs, *.ts"
check: '\.(get|post|put|patch|delete|all|use)\(\s*["''][^"'']*(/\*|\*)["'']'
check-if: '\bfrom\s+["'']express["'']|\brequire\(\s*["'']express["'']\s*\)'
skill: framework-guide
source: "Express, migrating to Express 5"
url: https://expressjs.com/en/guide/migrating-5.html
since: 0.3.0
---

## Why

Express 5 uses the new path-to-regexp syntax: a bare `*` and a trailing `?` no longer match.

## Fix

Give the wildcard a name (`*splat`) and put optional parts in braces (`{/:id}`).

## Examples

```js
// bad
app.get('/files/*', h)
app.get('/users/:id?', h)
// good
app.get('/files/*splat', h)
app.get('/users{/:id}', h)
```
