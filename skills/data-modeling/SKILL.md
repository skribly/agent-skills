---
name: data-modeling
description: Designs the tables of a new feature or reviews an existing schema - entities and their relations, keys, types, constraints, indexes, history, soft delete, tenants - from the questions the application will ask, and checks the SQL for a missing primary key, an unindexed foreign key, money as float, a status anything fits in. Draws the schema as a Mermaid diagram. Use for "/data-modeling", "$data-modeling", "design the database for", "which tables do I need", "review this schema", "should this be JSON or a table", "draw the ER diagram". Not for running the change (db-migrations).
license: MIT
compatibility: Requires Node.js 20+; never connects to a database.
metadata:
  title: Data modeling and schema review
  category: quality
  tags: database, schema, tables, constraints, erd
  stacks: database
  version: 0.7.0
---

# Data modeling

Project first: read `.skribly/project.json` and `.skribly/lessons.md` when they exist; their commands, conventions and lessons win over guesses. No profile: suggest the `project` skill once.

Code is replaced in a year, data stays. A rule the database keeps is true for every program; a rule in the code is true until the next import.

## 1. Collect

- The things, in the words of the business: one name per thing, used in tables, code and screens. Two names for one thing, or one for two: ask.
- The 5 most frequent questions and the 3 heaviest ("open orders of a customer, newest first"), and rows now and in three years.
- What must never happen: "an order without a customer", "a seat sold twice".

## 2. See what is there

A schema exists: get it as SQL (`pg_dump --schema-only`, `mysqldump --no-data`, `sqlite3 app.db .schema`; the user runs it when it needs a password), then `node scripts/schema-check.mjs schema.sql` (path relative to this file) for the problems and `--mermaid` for the picture. Follow its conventions for names and keys.

## 3. Decide

| Question | Default |
|---|---|
| can it exist alone, or many per parent? | then its own table, not a column list or `phone1, phone2` |
| key | a generated `bigint` or UUIDv7; the business number gets its own UNIQUE |
| may it be missing? | NOT NULL, unless "unknown" means something |
| several values | a CHECK or lookup table for a status; a join table with a key over both sides |
| money, time | `numeric` or whole minor units plus currency; a time with its zone |
| what the parent's delete does | RESTRICT; CASCADE only for true parts |
| a price at the time of sale | copied into the order: a fact, not a duplicate |

History, soft delete, tenants, trees, JSON, enums: [reference/decisions.md](reference/decisions.md).

## 4. Prove it

1. Write each "must never happen" as a constraint. What only code can keep is named in the report.
2. Write the frequent and heavy questions as SQL against the new tables. An awkward query means a wrong cut; each gets its index, no other index is added.
3. Run `schema-check.mjs` on the new SQL until no high finding is left without a reason.

A full pass from request to tables: [reference/example.md](reference/example.md).

## Rules

- Show tables and open questions, wait for the OK; then the `db-migrations` skill brings it to a live database.
- No table for a need nobody has stated.

## Report

The diagram, the constraints with the rule each keeps, the questions with their index, findings left with the reason, open questions.
