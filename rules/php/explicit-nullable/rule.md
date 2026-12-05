---
id: php/explicit-nullable
title: "A PHP 8.4 parameter with a `null` default declares its type as nullable (`?T` or `T|null`)."
severity: medium
versions: "8.4+"
applies: "*.php"
check: '[(,]\s*(?!mixed\s)[A-Za-z_\\][\w\\]*\s+\$\w+\s*=\s*null\b'
skill: framework-guide
source: "PHP manual, deprecated features in PHP 8.4"
url: https://www.php.net/manual/en/migration84.deprecated.php
since: 0.4.0
---

## Why

PHP 8.4 deprecates the implicit widening of `T $x = null` to accept null, so such signatures raise deprecation notices and will break in a later major.

## Fix

Write `?T $x = null` or `T|null $x = null`; when a required parameter follows, drop the default as well (`?T $x`).

## Examples

```php
// bad
function find(Filter $filter = null) {}
// good
function find(?Filter $filter = null) {}
```
