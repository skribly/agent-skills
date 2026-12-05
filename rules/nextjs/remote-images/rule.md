---
id: nextjs/remote-images
title: "Remote images are allowed with `images.remotePatterns`, not `images.domains`."
severity: low
versions: "14+"
applies: "next.config.*"
check: '\bdomains\s*:\s*\['
skill: framework-guide
source: "Next.js, upgrading to version 15"
url: https://nextjs.org/docs/app/guides/upgrading/version-15
since: 0.3.0
---

## Why

`images.domains` is deprecated and allows a whole host on any protocol and path.

## Fix

List each source as a pattern with protocol, hostname and, where you can, the path.

## Examples

```js
// bad
images: { domains: ['cdn.example.com'] }
// good
images: { remotePatterns: [{ protocol: 'https', hostname: 'cdn.example.com', pathname: '/media/**' }] }
```
