---
id: django/no-timezone-utc
title: "Code uses `datetime.timezone.utc`, not `django.utils.timezone.utc`."
severity: high
versions: "5.0+"
applies: "*.py"
check: 'from django\.utils\.timezone import[^#]*\butc\b|\bdjango\.utils\.timezone\.utc\b'
skill: framework-guide
source: "Django 5.0 release notes"
url: https://docs.djangoproject.com/en/5.0/releases/5.0/
since: 0.3.0
---

## Why

`django.utils.timezone.utc` is removed in 5.0, so the import fails.

## Fix

Import `timezone` from the standard `datetime` module.

## Examples

```python
# bad
from django.utils.timezone import utc
# good
from datetime import timezone
utc = timezone.utc
```
