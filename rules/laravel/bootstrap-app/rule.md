---
id: laravel/bootstrap-app
title: "A new Laravel 11 application sets middleware, exceptions and routing in `bootstrap/app.php`."
severity: high
versions: "11+"
applies: "*.php"
review-only: "An upgraded application may keep the Laravel 10 structure; only new applications change."
skill: framework-guide
source: "Laravel 11.x, directory structure"
url: https://laravel.com/docs/11.x/structure
since: 0.3.0
---

## Why

New 11 applications have no `app/Http/Kernel.php` and no exception handler class, so code added there is never loaded.

## Fix

Use `->withMiddleware()`, `->withExceptions()` and `->withRouting()` in `bootstrap/app.php`; an app upgraded from 10 may keep its Kernel, so read the files first.

## Examples

```php
// bad
// app/Http/Kernel.php
protected $middleware = [TrustProxies::class];
// good
->withMiddleware(function (Middleware $middleware) {
    $middleware->trustProxies(at: '*');
})
```
