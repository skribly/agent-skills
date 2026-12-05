---
id: nextjs/no-next-lint
title: "A Next.js 16 project runs the ESLint CLI, not `next lint`."
severity: low
versions: "16+"
applies: "package.json"
check: '"\w[\w:-]*"\s*:\s*"next lint\b'
skill: framework-guide
source: "Next.js, upgrading to version 16"
url: https://nextjs.org/docs/app/guides/upgrading/version-16
since: 0.3.0
---

## Why

`next lint` is removed in 16, so a script that calls it fails.

## Fix

Call `eslint .` in the `lint` script.

## Examples

bad:

```json
"lint": "next lint"
```

good:

```json
"lint": "eslint ."
```
