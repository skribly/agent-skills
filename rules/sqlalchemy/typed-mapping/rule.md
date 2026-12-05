---
id: sqlalchemy/typed-mapping
title: "New SQLAlchemy 2 models use `Mapped[...]` with `mapped_column()` in a `DeclarativeBase` subclass, one style per module."
severity: low
versions: "2.0+"
applies: "*.py"
review-only: "`Column()` models still work in SQLAlchemy 2; only new code is asked to use the new one, which a line cannot tell apart."
skill: framework-guide
source: "SQLAlchemy, migrating to 2.0"
url: https://docs.sqlalchemy.org/en/20/changelog/migration_20.html
since: 0.3.0
---

## Why

2.0 adds the typed declarative style; mixing it with `Column()` in one module makes types unreliable.

## Fix

Write new models in the typed style and keep one style per module.

## Examples

```python
# bad
id = Column(Integer, primary_key=True)
# good
id: Mapped[int] = mapped_column(primary_key=True)
```
