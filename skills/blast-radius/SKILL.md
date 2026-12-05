---
name: blast-radius
description: Finds what a change can break outside its own diff before it is committed or merged - every caller, importer, route, job, migration and configuration that depends on what changed, the one assumption the change relies on, and a quick proof of that assumption by running code (a test, a script, a query) instead of reading. Reports the risk in a few lines. Use for "/blast-radius", "$blast-radius", "what could this break", "is this change safe", before a risky commit.
license: MIT
compatibility: Requires git.
metadata:
  title: What a change breaks outside the diff
  category: quality
  tags: impact, risk, review
  version: 0.4.0
---

# Blast radius

Project first: read `.skribly/project.json` and `.skribly/lessons.md` when they exist; their commands, conventions and lessons win over guesses. No profile: suggest the `project` skill once.

## Steps

1. List what the diff changes in public shape: exported functions, types, routes, database columns, events, environment variables, CSS classes or design tokens, file paths others import.
2. For each, find the users outside the diff: `git grep -n <name>`, the route and job registries, migrations, other packages of a monorepo. Count them; open only the ones whose use differs.
3. Name the **one fact** the change depends on most (for example "no caller passes null", "the column is never read before the backfill"). Prove it by running something: a focused test, a script, a query on a seeded database. Reading code is not proof.
4. Check the paths no test covers: background jobs, scheduled tasks, other languages' files, mobile widths, old data.

## Output

```
changed: formatPrice(amount, currency) - currency now required
users: 14 call sites, 2 without currency (src/mail/receipt.ts:40, src/pdf/invoice.ts:88)
key fact: every stored order has a currency - proved: SELECT count(*) WHERE currency IS NULL -> 0
untested paths: the nightly invoice job
Risk: medium - fix the 2 call sites before commit
```
