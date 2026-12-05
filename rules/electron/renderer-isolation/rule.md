---
id: electron/renderer-isolation
title: "No Electron window turns on `nodeIntegration` or turns off `contextIsolation`, `sandbox` or `webSecurity`."
severity: critical
versions: "12+"
applies: "*.js, *.mjs, *.cjs, *.ts, *.mts, *.html"
check: '\b(nodeIntegration|nodeIntegrationInWorker)\s*:\s*true\b|\b(contextIsolation|sandbox|webSecurity)\s*:\s*false\b|<webview[^>]*\snodeintegration\b'
skill: framework-guide
source: "Electron, security checklist"
url: https://www.electronjs.org/docs/latest/tutorial/security
since: 0.4.0
---

## Why

With Node in the renderer or context isolation off, a cross-site scripting bug in loaded content runs code on the person's computer; turning context isolation off also turns the sandbox off, and `webSecurity: false` drops the same-origin policy.

## Fix

Keep the defaults (Node integration off, context isolation and sandbox on) and give the page what it needs through a preload script and `contextBridge`.

## Examples

```js
// bad
new BrowserWindow({ webPreferences: { nodeIntegration: true, contextIsolation: false } })
// good
new BrowserWindow({ webPreferences: { preload: path.join(__dirname, 'preload.js') } })
```
