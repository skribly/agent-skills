---
id: drizzle/sql-raw-values
title: "Values reach a Drizzle query through the `sql` template, never interpolated into `sql.raw()`."
severity: high
applies: "*.ts, *.tsx, *.js, *.mjs, *.cjs"
check: '\bsql\.raw\(\s*`[^`]*\$\{'
check-if: 'drizzle-orm'
skill: security-audit
source: "Drizzle ORM, magic sql operator"
url: https://orm.drizzle.team/docs/sql
since: 0.4.0
---

## Why

The `sql` template sends each `${value}` as a bound parameter and escapes table and column names; `sql.raw()` pastes its string into the query unescaped, so a value inside it is an SQL injection.

## Fix

Write the query with the `sql` template and pass values as `${value}`; keep `sql.raw()` for constant fragments the code itself builds.

## Examples

```ts
// bad
await db.execute(sql.raw(`select * from users where email = '${email}'`))
// good
await db.execute(sql`select * from ${users} where ${users.email} = ${email}`)
```
