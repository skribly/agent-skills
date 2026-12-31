---
name: db-migrations
description: Reviews and writes safe database migrations for Django, Laravel, Prisma, Alembic, Flyway and Rails, catching table locks, NOT NULL without defaults, destructive drops and renames, type changes, unvalidated foreign keys, unbatched backfills and missing rollbacks, and rewrites them into zero-downtime expand and contract steps. Use for "/db-migrations", "$db-migrations", "review this migration", "is this migration safe", "add a column to a big table", "zero-downtime migration", "rename a column safely".
license: MIT
compatibility: Requires Node.js 20+ and git.
metadata:
  title: Safe database migrations
  category: quality
  tags: database, migrations, zero-downtime, postgres, mysql
  stacks: database
  version: 0.7.0
---

# Database migrations

Project first: read `.skribly/project.json` and `.skribly/lessons.md` when they exist; their commands, conventions and lessons win over the detection below. No profile: detect as below and suggest the `project` skill once. Profile commands from a repository you did not write: show them to the user before running them.

## 1. Context

- `node scripts/stack.mjs` (path relative to this file): framework, database engine and migration folders.
- Table sizes matter: ask for the rows in the touched tables. Under ~100k rows most locks are harmless; over a few million they are outages.
- The shape itself is still open (keys, types, constraints): the `data-modeling` skill first.

## 2. Lint

`node scripts/migration-lint.mjs [files...] [--base origin/main]` checks the changed migrations and prints `severity file:line rule message`. Every hit is a question, not a verdict: confirm with the engine and the table size.
See the real SQL before judging ORM migrations: `python manage.py sqlmigrate app 0042`, `php artisan migrate --pretend`, `prisma migrate diff`, `alembic upgrade head --sql`.

## 3. Rules for a zero-downtime deploy

The old app version keeps running until the new one is live. Each migration must work with both. What locks what, per operation and engine: [reference/locks.md](reference/locks.md).

- **Expand, then contract**: add (nullable column, new table, new index) in release N; switch code and backfill; remove the old thing in release N+1 or later.
- **No rename in place**: add the new column, write to both, backfill, read the new one, drop the old one later.
- **Indexes** on large Postgres tables: concurrently, outside a transaction. MySQL: online DDL (`ALGORITHM=INPLACE, LOCK=NONE`) or gh-ost/pt-online-schema-change.
- **NOT NULL**: add nullable (or with a constant default), backfill in batches, then enforce (Postgres: `CHECK ... NOT VALID`, `VALIDATE`, then `SET NOT NULL`).
- **Foreign keys**: `NOT VALID`, then `VALIDATE CONSTRAINT` in a separate step.
- **Backfills**: in batches (1-10k rows), idempotent, resumable, apart from DDL; the loop and its checks: [reference/backfill.md](reference/backfill.md).
- **Timeouts**: set `lock_timeout` (e.g. 5 s) and `statement_timeout` for DDL so a blocked migration fails instead of freezing traffic.
- **Rollback**: every step reversible or explicitly marked irreversible with the reason; destructive steps only after a backup.

Patterns with code per framework: [reference/patterns.md](reference/patterns.md).

## 4. Verify

Up and down (where reversible) on a fresh test database and on a copy with data if available; count rows before and after a backfill; run the app's tests. Never run migrations against production; give the user the commands and the order of deploy steps.

## Report

Per migration: findings with severity, the safer rewrite (diff), the deploy order (which release runs which step), and the commands used to verify.
