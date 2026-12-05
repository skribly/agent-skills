---
id: django/no-index-together
title: "Django 5.1 models declare composite indexes in `Meta.indexes`."
severity: medium
versions: "5.1+"
applies: "*.py"
check: '\bindex_together\s*='
check-if: '\bdjango\b'
skill: framework-guide
source: "Django 5.1 release notes"
url: https://docs.djangoproject.com/en/5.1/releases/5.1/
since: 0.3.0
---

## Why

`Meta.index_together` is removed in 5.1.

## Fix

Use `models.Index(fields=[...])` in `Meta.indexes` and make a migration.

## Examples

```python
# bad
index_together = [('user', 'created')]
# good
indexes = [models.Index(fields=['user', 'created'])]
```
