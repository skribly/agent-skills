---
id: php/strict-types
title: "Every PHP file starts with `declare(strict_types=1);`."
severity: medium
applies: "*.php"
review-only: "The bad case is a missing declaration, which no line shows."
skill: backend-tests
source: "PHP manual, strict typing"
url: https://www.php.net/manual/en/language.types.declarations.php#language.types.declarations.strict
since: 0.3.0
---

## Why

Without it PHP silently coerces scalar arguments (the string `"5"` passes as an `int`, `true` as `1`), so type declarations stop catching bugs.

## Fix

Add `declare(strict_types=1);` as the first statement of each file; fix the calls that now throw a `TypeError`.

## Examples

```php
<?php
// bad: no declare, quantity('3') is accepted
function quantity(int $n): int { return $n; }

<?php
// good
declare(strict_types=1);
function quantity(int $n): int { return $n; }
```
