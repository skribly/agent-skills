---
id: node/no-sync-io-in-handlers
title: "A request handler never calls a `*Sync` file, crypto or zlib function."
severity: high
applies: "*.js, *.mjs, *.cjs, *.ts"
review-only: "`*Sync` calls are fine at start-up; only those inside a request handler count."
skill: perf-backend
source: "Node.js, Don't block the event loop"
url: https://nodejs.org/en/learn/asynchronous-work/dont-block-the-event-loop
since: 0.3.0
---

## Why

Node.js serves every request on one event loop. A synchronous call such as `readFileSync` or `pbkdf2Sync` inside a handler stops all other requests until it returns.

## Fix

Use the promise API (`fs/promises`, `crypto.pbkdf2` with a callback or `util.promisify`), or do the work once at start-up, outside the handler.

## Examples

```js
// bad
app.get('/terms', (req, res) => res.send(fs.readFileSync('terms.html', 'utf8')))
// good
app.get('/terms', async (req, res) => res.send(await readFile('terms.html', 'utf8')))
```
