---
id: laravel/casts-method
title: "New Laravel 11 models declare casts in a `casts()` method, one style per model."
severity: low
versions: "11+"
applies: "*.php"
review-only: "The `$casts` property still works; only new code is asked to use the new one, which a line cannot tell apart."
skill: framework-guide
source: "Laravel 11.x, upgrade guide"
url: https://laravel.com/docs/11.x/upgrade
since: 0.3.0
---

## Why

11 introduced the method form; mixing it with the `$casts` property in one model hides which wins.

## Fix

Write `protected function casts(): array` in new models and keep one style per model.

## Examples

```php
// bad
protected $casts = ['paid_at' => 'datetime'];
// good
protected function casts(): array
{
    return ['paid_at' => 'datetime'];
}
```
