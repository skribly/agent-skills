---
id: postgres/uuidv7-keys
title: "A UUID key that PostgreSQL 18 generates uses `uuidv7()` unless its creation time must stay hidden."
severity: low
versions: "18+"
applies: "*.sql, **/migrations/**"
review-only: "A random key is right when the creation time must stay hidden; only the design tells."
skill: framework-guide
source: "PostgreSQL 18, UUID functions"
url: https://www.postgresql.org/docs/18/functions-uuid.html
since: 0.4.0
---

## Why

Version 4 UUIDs from `gen_random_uuid()` land at random places in the primary key index; `uuidv7()` values grow with time, so inserts stay at the end of the index. The time can be read back with `uuid_extract_timestamp()`.

## Fix

Use `DEFAULT uuidv7()` for new keys; keep `uuidv4()` (or `gen_random_uuid()`) where the key is shown to people and must not reveal when the row was made.

## Examples

```sql
-- bad
id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
-- good
id uuid PRIMARY KEY DEFAULT uuidv7(),
```
