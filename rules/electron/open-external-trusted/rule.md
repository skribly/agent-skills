---
id: electron/open-external-trusted
title: "Electron passes only trusted, checked URLs to `shell.openExternal`."
severity: high
versions: "12+"
applies: "*.js, *.mjs, *.cjs, *.ts, *.mts"
review-only: "A variable may already be checked against an allowlist a few lines up; only reading the code tells."
skill: framework-guide
source: "Electron, security checklist"
url: https://www.electronjs.org/docs/latest/tutorial/security
since: 0.4.0
---

## Why

`shell.openExternal` hands the URL to the operating system, which opens it with whatever program owns the scheme, so a URL from page content can start programs on the computer.

## Fix

Parse the URL, allow only `https:` (and `mailto:` if needed) to known hosts, and refuse everything else.

## Examples

```js
// bad
shell.openExternal(url)
// good
if (new URL(url).protocol === 'https:' && ALLOWED_HOSTS.has(new URL(url).host)) shell.openExternal(url)
```
