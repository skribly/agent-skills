---
id: electron/one-method-per-message
title: "An Electron preload exposes one function per IPC message, never `ipcRenderer` or its methods themselves."
severity: high
versions: "12+"
applies: "*.js, *.mjs, *.cjs, *.ts, *.mts"
check: '^\s*\w+\s*:\s*ipcRenderer(\.\w+)?\s*,?\s*$|exposeInMainWorld\([^)]*,\s*ipcRenderer\s*\)'
check-if: 'contextBridge'
skill: framework-guide
source: "Electron, context isolation"
url: https://www.electronjs.org/docs/latest/tutorial/context-isolation
since: 0.4.0
---

## Why

Handing `ipcRenderer.send` or the whole module to the page lets any script in it send any message with any arguments to the main process.

## Fix

Expose named functions that each call one channel with fixed arguments, such as `loadPreferences: () => ipcRenderer.invoke('load-prefs')`.

## Examples

```js
// bad
contextBridge.exposeInMainWorld('api', {
  send: ipcRenderer.send
})
// good
contextBridge.exposeInMainWorld('api', {
  loadPreferences: () => ipcRenderer.invoke('load-prefs')
})
```
