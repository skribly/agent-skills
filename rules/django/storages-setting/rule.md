---
id: django/storages-setting
title: "Django 5.1 configures file storage in `STORAGES`."
severity: high
versions: "5.1+"
applies: "settings.py, **/settings/*.py"
check: '^\s*(DEFAULT_FILE_STORAGE|STATICFILES_STORAGE)\s*='
skill: framework-guide
source: "Django 5.1 release notes"
url: https://docs.djangoproject.com/en/5.1/releases/5.1/
since: 0.3.0
---

## Why

`DEFAULT_FILE_STORAGE` and `STATICFILES_STORAGE` are removed in 5.1, so the old settings are ignored.

## Fix

Set `STORAGES = {"default": {...}, "staticfiles": {...}}`.

## Examples

```python
# bad
STATICFILES_STORAGE = 'whitenoise.storage.CompressedManifestStaticFilesStorage'
# good
STORAGES = {
    'default': {'BACKEND': 'django.core.files.storage.FileSystemStorage'},
    'staticfiles': {'BACKEND': 'whitenoise.storage.CompressedManifestStaticFilesStorage'},
}
```
