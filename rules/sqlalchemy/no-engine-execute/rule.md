---
id: sqlalchemy/no-engine-execute
title: "SQLAlchemy 2 code runs statements on a connection and commits explicitly."
severity: high
versions: "2.0+"
applies: "*.py"
check: '\bengine\.execute\('
check-if: '\bsqlalchemy\b'
skill: framework-guide
source: "SQLAlchemy, migrating to 2.0"
url: https://docs.sqlalchemy.org/en/20/changelog/migration_20.html
since: 0.3.0
---

## Why

`engine.execute()` is removed in 2.0 and there is no autocommit.

## Fix

Open a connection with `with engine.connect() as conn:` (or `engine.begin()`) and call `conn.commit()`.

## Examples

```python
# bad
engine.execute(text('delete from sessions'))
# good
with engine.begin() as conn:
    conn.execute(text('delete from sessions'))
```
