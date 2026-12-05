---
id: nextjs/async-request-apis
title: "`params`, `searchParams`, `cookies()`, `headers()` and `draftMode()` are awaited before use."
severity: high
versions: "15+"
applies: "**/app/**, **/pages/**, middleware.*, proxy.*, next.config.*"
review-only: "`params.x` in a page cannot be told apart on one line from other objects named `params`."
skill: framework-guide
source: "Next.js, upgrading to version 15"
url: https://nextjs.org/docs/app/guides/upgrading/version-15
since: 0.3.0
---

## Why

They became async in 15 and 16 drops the synchronous access, so reading them directly gives a promise, not the value.

## Fix

`await params` (and `searchParams`) in pages, layouts and route handlers, and `await cookies()`, `await headers()`, `await draftMode()`.

## Examples

```tsx
// bad
const { slug } = params
// good
const { slug } = await params
const jar = await cookies()
```
