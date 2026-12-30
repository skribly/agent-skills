---
name: blast-radius
description: Finds what a change can break outside its own diff before it is committed or merged - every caller, importer, route, job, migration and configuration that depends on what changed, the one assumption the change relies on, and a quick proof of that assumption by running code (a test, a script, a query) instead of reading. Reports the risk in a few lines. Use for "/blast-radius", "$blast-radius", "what could this break", "is this change safe", before a risky commit.
license: MIT
compatibility: Requires Node.js 20+ and git.
metadata:
  title: What a change breaks outside the diff
  category: quality
  tags: impact, risk, review
  version: 0.6.0
---

# Blast radius

Project first: read `.skribly/project.json` and `.skribly/lessons.md` when they exist; their commands, conventions and lessons win over guesses. No profile: suggest the `project` skill once.

## Steps

1. `node scripts/surface.mjs [--base <ref>]` lists the exports, routes and environment variables the change removed, altered or moved, with the uses left. Add by hand what it cannot see: database columns, events, cache keys, CSS tokens, file formats, a changed default.
2. For each, open only the users whose use differs: other packages of a monorepo, jobs, mails, other languages. Nothing found by name: names built from strings, reflection, clients outside the repository ([reference/hidden-users.md](reference/hidden-users.md)).
3. Name the **one fact** the change depends on most ("no caller passes null"). Prove it by running something: a focused test, a script, a query on a seeded database. Reading code is not proof.
4. Check the paths no test covers: jobs, mobile widths, old data, the old version running beside the new one during a deploy.

## Output

```
changed: formatPrice(amount, currency) - currency now required
users: 14 call sites, 2 without currency (src/mail/receipt.ts:40, src/pdf/invoice.ts:88)
key fact: every stored order has a currency - proved: SELECT count(*) WHERE currency IS NULL -> 0
untested paths: the nightly invoice job
Risk: medium - fix the 2 call sites before commit
```
