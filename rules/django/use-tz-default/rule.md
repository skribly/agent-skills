---
id: django/use-tz-default
title: "Django 5 code stores aware datetimes from `django.utils.timezone.now()`."
severity: medium
versions: "5.0+"
applies: "*.py"
check: '\bdatetime\.(utcnow|now)\(\)'
check-if: '\bdjango\b'
skill: framework-guide
source: "Django 5.0 release notes"
url: https://docs.djangoproject.com/en/5.0/releases/5.0/
since: 0.3.0
---

## Why

`USE_TZ` is `True` by default from 5.0, so saving a naive `datetime.now()` raises a warning and comparing it with an aware value raises an error.

## Fix

Use `timezone.now()` and aware datetimes; set `USE_TZ` explicitly only on purpose.

## Examples

```python
# bad
created = datetime.now()
# good
from django.utils import timezone
created = timezone.now()
```
