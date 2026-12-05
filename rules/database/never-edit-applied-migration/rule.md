---
id: database/never-edit-applied-migration
title: "A migration that already ran anywhere is never edited; a new migration makes the change."
severity: high
applies: "**/migrations/**, **/migrate/**, **/db/migrate/**"
review-only: "Whether a migration already ran is in the git history and the database, not in the file."
skill: db-migrations
source: "Rails Guides, changing existing migrations"
url: https://guides.rubyonrails.org/active_record_migrations.html#changing-existing-migrations
since: 0.3.0
---

## Why

The migration table records it as done, so an edited file never runs again on staging, production or a colleague's machine, and the schemas drift apart.

## Fix

Write a new migration with the change. Edit a migration only while it has run nowhere but your own database, and roll it back first.

## Examples

```text
# bad: change 2026_01_10_create_orders to add a column after it was deployed
# good: add 2026_02_03_add_status_to_orders with the new column
```
