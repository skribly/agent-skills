---
id: astro/no-astro-db
title: "An Astro 7 project does not import `astro:db` or depend on `@astrojs/db`, which v7 removed."
severity: high
versions: "7+"
applies: "*.astro, *.ts, *.mts, *.js, *.mjs, package.json, astro.config.*"
check: '["'']astro:db["'']|@astrojs/db\b'
skill: framework-guide
source: "Astro, upgrade to v7"
url: https://docs.astro.build/en/guides/upgrade-to/v7/
since: 0.4.0
---

## Why

Astro 7 removed `@astrojs/db` and no longer maintains it, so a project that still uses it does not build.

## Fix

Remove the package and move the tables to Drizzle ORM used directly, to `node:sqlite` with the Node adapter, or to the database client of the host.

## Examples

```ts
// bad
import { db, Comment } from 'astro:db'
// good
import { drizzle } from 'drizzle-orm/node-postgres'
```
