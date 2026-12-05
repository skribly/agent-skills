---
id: php/no-user-error
title: "PHP 8.4 code throws an exception instead of calling `trigger_error()` with `E_USER_ERROR`."
severity: low
versions: "8.4+"
applies: "*.php"
check: '\bE_USER_ERROR\b'
skill: framework-guide
source: "PHP manual, deprecated features in PHP 8.4"
url: https://www.php.net/manual/en/migration84.deprecated.php
since: 0.4.0
---

## Why

Passing `E_USER_ERROR` to `trigger_error()` is deprecated in 8.4; it stopped the script without the stack unwinding that `finally` blocks and callers expect.

## Fix

Throw a suitable exception, or call `exit()` when ending the process is really the intent.

## Examples

```php
// bad
trigger_error('Config file missing', E_USER_ERROR);
// good
throw new RuntimeException('Config file missing');
```
