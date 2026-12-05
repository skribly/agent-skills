---
id: laravel/providers-file
title: "Laravel 11 lists extra service providers in `bootstrap/providers.php`, not `config/app.php`."
severity: medium
versions: "11+"
applies: "*.php"
review-only: "An upgraded application may keep its providers in `config/app.php`; only new applications change."
skill: framework-guide
source: "Laravel 11.x, directory structure"
url: https://laravel.com/docs/11.x/structure
since: 0.3.0
---

## Why

11 keeps one `AppServiceProvider` and reads the provider list from `bootstrap/providers.php`.

## Fix

Add the class to the array in `bootstrap/providers.php`.

## Examples

```php
// bad
// config/app.php
'providers' => [..., App\Providers\BillingServiceProvider::class],
// good
// bootstrap/providers.php
return [App\Providers\AppServiceProvider::class, App\Providers\BillingServiceProvider::class];
```
