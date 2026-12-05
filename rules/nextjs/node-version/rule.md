---
id: nextjs/node-version
title: "Next.js 16 runs on Node.js 20.9 or newer with TypeScript 5.1 or newer."
severity: medium
versions: "16+"
applies: "package.json, .nvmrc, Dockerfile, .github/workflows/*.yml"
review-only: "The Node.js version comes from several files and the CI image together."
skill: framework-guide
source: "Next.js, upgrading to version 16"
url: https://nextjs.org/docs/app/guides/upgrading/version-16
since: 0.3.0
---

## Why

Older Node.js or TypeScript versions are below the minimum of 16, so the build or the dev server refuses to run.

## Fix

Raise `engines`, `.nvmrc`, the Docker base image and the CI Node version together.

## Examples

bad:

```json
"engines": { "node": ">=18" }
```

good:

```json
"engines": { "node": ">=20.9" }
```
