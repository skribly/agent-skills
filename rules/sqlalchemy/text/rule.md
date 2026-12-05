---
id: sqlalchemy/text
title: "Raw SQL strings are wrapped in `text()`."
severity: high
versions: "2.0+"
applies: "*.py"
check: '\.execute\(\s*f?("|'')(SELECT|INSERT|UPDATE|DELETE|select|insert|update|delete)\b'
check-if: '\bsqlalchemy\b'
skill: framework-guide
source: "SQLAlchemy, migrating to 2.0"
url: https://docs.sqlalchemy.org/en/20/changelog/migration_20.html
since: 0.3.0
---

## Why

2.0 refuses a plain string in `execute()`.

## Fix

Wrap the string and bind values as parameters.

## Examples

```python
# bad
conn.execute("select 1")
# good
conn.execute(text("select 1"))
```
