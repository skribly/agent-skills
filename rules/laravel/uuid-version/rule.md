---
id: laravel/uuid-version
title: "Laravel 12 models use `HasUuids` for ordered UUIDv7 keys and `HasVersion4Uuids` to keep version 4, never the removed `HasVersion7Uuids`."
severity: medium
versions: "12+"
applies: "*.php"
check: '\bHasVersion7Uuids\b'
skill: framework-guide
source: "Laravel 12, upgrade guide"
url: https://laravel.com/docs/12.x/upgrade
since: 0.4.0
---

## Why

In 12 `HasUuids` produces UUIDv7 and `HasVersion7Uuids` is gone, so an import of it fails and a model that relied on version 4 keys silently switches format.

## Fix

Replace `HasVersion7Uuids` with `HasUuids`; where keys must stay version 4, import `HasVersion4Uuids` instead.

## Examples

```php
// bad
use Illuminate\Database\Eloquent\Concerns\HasVersion7Uuids;
// good
use Illuminate\Database\Eloquent\Concerns\HasUuids;
```
