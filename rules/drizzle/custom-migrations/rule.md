---
id: drizzle/custom-migrations
title: "Hand-written SQL for a Drizzle project goes into a file made by `drizzle-kit generate --custom`."
severity: medium
applies: "*.sql, drizzle.config.*, **/drizzle/**, **/migrations/**"
review-only: "A hand-made file and a generated one look the same line by line; only the migration history tells."
skill: db-migrations
source: "Drizzle ORM, custom migrations"
url: https://orm.drizzle.team/docs/kit-custom-migrations
since: 0.4.0
---

## Why

drizzle-kit names and places the migrations it generates so that `drizzle-kit migrate` runs them in order and records them; a seed or a DDL change drizzle-kit cannot express belongs in that same sequence, not in a script run by hand.

## Fix

Run `drizzle-kit generate --custom --name=<what-it-does>`, write the SQL into the empty file it creates, and apply it with `drizzle-kit migrate` like the generated ones.

## Examples

```sql
-- bad: scripts/seed-users.sql, run by hand with psql
INSERT INTO users (name) VALUES ('Ada');
-- good: the file created by drizzle-kit generate --custom --name=seed-users
INSERT INTO users (name) VALUES ('Ada');
```
