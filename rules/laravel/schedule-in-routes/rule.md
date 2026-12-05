---
id: laravel/schedule-in-routes
title: "Laravel 11 schedules live in `routes/console.php`."
severity: medium
versions: "11+"
applies: "*.php"
review-only: "An upgraded application may keep its console kernel; only new applications change."
skill: framework-guide
source: "Laravel 11.x, upgrade guide"
url: https://laravel.com/docs/11.x/upgrade
since: 0.3.0
---

## Why

New 11 applications have no console Kernel, so a `schedule()` method there never runs.

## Fix

Use the `Schedule` facade in `routes/console.php`.

## Examples

```php
// bad
// app/Console/Kernel.php
$schedule->command('report:send')->daily();
// good
// routes/console.php
Schedule::command('report:send')->daily();
```
