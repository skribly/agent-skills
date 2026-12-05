# Django: rules

Generated from `rules/django/` by `agent-skills manifest --write`; change the rule files, not this one.

- **django/no-timezone-utc** (high, 5.0+): Code uses `datetime.timezone.utc`, not `django.utils.timezone.utc`. Fix: Import `timezone` from the standard `datetime` module. [source](https://docs.djangoproject.com/en/5.0/releases/5.0/)
- **django/storages-setting** (high, 5.1+): Django 5.1 configures file storage in `STORAGES`. Fix: Set `STORAGES = {"default": {...}, "staticfiles": {...}}`. [source](https://docs.djangoproject.com/en/5.1/releases/5.1/)
- **django/no-index-together** (medium, 5.1+): Django 5.1 models declare composite indexes in `Meta.indexes`. Fix: Use `models.Index(fields=[...])` in `Meta.indexes` and make a migration. [source](https://docs.djangoproject.com/en/5.1/releases/5.1/)
- **django/use-tz-default** (medium, 5.0+): Django 5 code stores aware datetimes from `django.utils.timezone.now()`. Fix: Use `timezone.now()` and aware datetimes; set `USE_TZ` explicitly only on purpose. [source](https://docs.djangoproject.com/en/5.0/releases/5.0/)
- **django/no-use-l10n** (low, 5.0+): Django 5 settings do not set `USE_L10N`. Fix: Delete the line. [source](https://docs.djangoproject.com/en/5.0/releases/5.0/)
