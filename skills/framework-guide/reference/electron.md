# Electron: rules

Generated from `rules/electron/` by `agent-skills manifest --write`; change the rule files, not this one.

- **electron/renderer-isolation** (critical, 12+): No Electron window turns on `nodeIntegration` or turns off `contextIsolation`, `sandbox` or `webSecurity`. Fix: Keep the defaults (Node integration off, context isolation and sandbox on) and give the page what it needs through a preload script and `contextBridge`. [source](https://www.electronjs.org/docs/latest/tutorial/security)
- **electron/one-method-per-message** (high, 12+): An Electron preload exposes one function per IPC message, never `ipcRenderer` or its methods themselves. Fix: Expose named functions that each call one channel with fixed arguments, such as `loadPreferences: () => ipcRenderer.invoke('load-prefs')`. [source](https://www.electronjs.org/docs/latest/tutorial/context-isolation)
- **electron/open-external-trusted** (high, 12+): Electron passes only trusted, checked URLs to `shell.openExternal`. Fix: Parse the URL, allow only `https:` (and `mailto:` if needed) to known hosts, and refuse everything else. [source](https://www.electronjs.org/docs/latest/tutorial/security)
- **electron/validate-ipc-sender** (high, 12+): Every Electron IPC handler in the main process checks the origin of the sending frame before it acts. Fix: Check `event.senderFrame` (it can be null) against an allowlist of origins, using its `origin` rather than its URL, and return nothing when it does not match. [source](https://www.electronjs.org/docs/latest/tutorial/security)
