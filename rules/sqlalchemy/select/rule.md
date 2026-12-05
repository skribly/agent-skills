---
id: sqlalchemy/select
title: "SQLAlchemy 2 queries use `select()` with `session.execute()` or `session.scalars()`."
severity: medium
versions: "2.0+"
applies: "*.py"
check: '\bsession\.query\('
check-if: '\bsqlalchemy\b'
skill: framework-guide
source: "SQLAlchemy, migrating to 2.0"
url: https://docs.sqlalchemy.org/en/20/changelog/migration_20.html
since: 0.3.0
---

## Why

`session.query()` is the legacy 1.x API in 2.0.

## Fix

Build a `select()` and run it through the session.

## Examples

```python
# bad
users = session.query(User).filter(User.active).all()
# good
users = session.scalars(select(User).where(User.active)).all()
```
