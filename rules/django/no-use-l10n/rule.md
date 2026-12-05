---
id: django/no-use-l10n
title: "Django 5 settings do not set `USE_L10N`."
severity: low
versions: "5.0+"
applies: "settings.py, **/settings/*.py"
check: '^\s*USE_L10N\s*='
skill: framework-guide
source: "Django 5.0 release notes"
url: https://docs.djangoproject.com/en/5.0/releases/5.0/
since: 0.3.0
---

## Why

The setting is removed in 5.0; localised formatting is always on.

## Fix

Delete the line.

## Examples

```python
# bad
USE_L10N = True
# good
# no USE_L10N
```
