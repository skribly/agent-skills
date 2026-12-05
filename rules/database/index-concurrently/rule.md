---
id: database/index-concurrently
title: "On a live PostgreSQL table an index is built with `CREATE INDEX CONCURRENTLY`."
severity: high
applies: "*.sql, **/migrations/**, **/migrate/**"
review-only: "A plain index is right on a table created in the same migration; only the table's history tells."
skill: db-migrations
source: "PostgreSQL docs, CREATE INDEX, building indexes concurrently"
url: https://www.postgresql.org/docs/current/sql-createindex.html#SQL-CREATEINDEX-CONCURRENTLY
since: 0.3.0
---

## Why

A plain `CREATE INDEX` locks the table against writes until the build ends, which on a large table is minutes of failed inserts and updates.

## Fix

Use `CREATE INDEX CONCURRENTLY` in a migration that does not run in a transaction (Django `atomic = False` with `AddIndexConcurrently`, Rails `disable_ddl_transaction!` with `algorithm: :concurrently`). Check for an `INVALID` index if it fails.

## Examples

```sql
-- bad
CREATE INDEX orders_user_id_idx ON orders (user_id);
-- good
CREATE INDEX CONCURRENTLY orders_user_id_idx ON orders (user_id);
```
