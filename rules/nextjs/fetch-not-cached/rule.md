---
id: nextjs/fetch-not-cached
title: "Code does not assume `fetch` or a `GET` route handler is cached; it opts in when it needs a cache."
severity: medium
versions: "15+"
applies: "**/app/**, **/pages/**, middleware.*, proxy.*, next.config.*"
review-only: "Whether code relies on a cache is a reading of the code, not a pattern."
skill: framework-guide
source: "Next.js, upgrading to version 15"
url: https://nextjs.org/docs/app/guides/upgrading/version-15
since: 0.3.0
---

## Why

Since 15 neither is cached by default, so code written for the 14 default refetches on every request.

## Fix

Opt in with `fetch(url, { cache: 'force-cache' })` or the route's caching config where a cached answer is wanted.

## Examples

```ts
// bad
const res = await fetch(url) // expects the 14 cache
// good
const res = await fetch(url, { cache: 'force-cache' })
```
