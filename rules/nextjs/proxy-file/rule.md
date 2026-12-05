---
id: nextjs/proxy-file
title: "A Next.js 16 project writes `proxy.ts` exporting `proxy`, not a new `middleware.ts`."
severity: high
versions: "16+"
applies: "**/app/**, **/pages/**, middleware.*, proxy.*, next.config.*"
check: '\bexport\s+(async\s+)?function\s+middleware\b|\bexport\s+const\s+middleware\b'
skill: framework-guide
source: "Next.js, upgrading to version 16"
url: https://nextjs.org/docs/app/guides/upgrading/version-16
since: 0.3.0
---

## Why

The `middleware` file convention is deprecated in 16 and renamed to `proxy`.

## Fix

Put the logic in `proxy.ts` at the same place and export a function named `proxy`.

## Examples

```ts
// bad
// middleware.ts
export function middleware(request) {}
// good
// proxy.ts
export function proxy(request) {}
```
