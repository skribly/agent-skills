---
id: laravel/install-api
title: "An API in Laravel 11 is added with `php artisan install:api`, not a hand-made `routes/api.php`."
severity: medium
versions: "11+"
applies: "*.php"
review-only: "The bad case is a hand-made `routes/api.php`, which looks the same as a generated one."
skill: framework-guide
source: "Laravel 11.x, upgrade guide"
url: https://laravel.com/docs/11.x/upgrade
since: 0.3.0
---

## Why

11 ships without `routes/api.php` and Sanctum; the command adds both and wires the routes.

## Fix

Run `php artisan install:api` (and `install:broadcasting` for channels).

## Examples

```text
# bad: create routes/api.php by hand
# good: php artisan install:api
```
