---
id: electron/validate-ipc-sender
title: "Every Electron IPC handler in the main process checks the origin of the sending frame before it acts."
severity: high
versions: "12+"
applies: "*.js, *.mjs, *.cjs, *.ts, *.mts"
review-only: "The check usually sits in the lines after the handler starts, which no single line shows."
skill: framework-guide
source: "Electron, security checklist"
url: https://www.electronjs.org/docs/latest/tutorial/security
since: 0.4.0
---

## Why

Any frame can send IPC messages, iframes and child windows included, so a handler that returns data or does privileged work without a check serves third-party content too.

## Fix

Check `event.senderFrame` (it can be null) against an allowlist of origins, using its `origin` rather than its URL, and return nothing when it does not match.

## Examples

```js
// bad
ipcMain.handle('get-secrets', () => getSecrets())
// good
ipcMain.handle('get-secrets', (event) => (trusted(event.senderFrame) ? getSecrets() : null))
```
