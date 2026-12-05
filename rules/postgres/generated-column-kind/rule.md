---
id: postgres/generated-column-kind
title: "A PostgreSQL 18 generated column says `STORED` or `VIRTUAL` instead of relying on the default."
severity: medium
versions: "18+"
applies: "*.sql, **/migrations/**"
check: 'GENERATED\s+ALWAYS\s+AS\s*\(.*\)\s*,?\s*$'
skill: framework-guide
source: "PostgreSQL 18, generated columns"
url: https://www.postgresql.org/docs/18/ddl-generated-columns.html
since: 0.4.0
---

## Why

From 18 a generated column without a keyword is virtual: computed on every read, stored nowhere, and limited to built-in functions and types, so DDL written for 17, where only stored columns existed, now means something else.

## Fix

Write `STORED` when the value should be computed on write and kept (for example to index it or to use a user-defined function), and `VIRTUAL` when computing it on read is the intent.

## Examples

```sql
-- bad
total numeric GENERATED ALWAYS AS (price * quantity),
-- good
total numeric GENERATED ALWAYS AS (price * quantity) STORED,
```
