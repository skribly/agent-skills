---
id: php/prepared-statements
title: "SQL never concatenates request values; it binds them with prepared statements."
severity: critical
applies: "*.php"
check: '(->query|->exec|\bmysqli_query)\(.*["'']\s*\.\s*\$'
skill: security-audit
source: "PHP manual, prepared statements and stored procedures"
url: https://www.php.net/manual/en/pdo.prepared-statements.php
since: 0.3.0
---

## Why

A value pasted into the SQL text can end the string and add its own SQL (SQL injection). A bound parameter is sent apart from the query and is never parsed as SQL.

## Fix

Use `$pdo->prepare()` with `?` or `:name` placeholders and pass the values to `execute()`, or the query builder of the framework. Column names from the request go through an allowlist.

## Examples

```php
// bad
$pdo->query("SELECT * FROM users WHERE email = '" . $_GET['email'] . "'");
// good
$stmt = $pdo->prepare('SELECT * FROM users WHERE email = ?');
$stmt->execute([$_GET['email']]);
```
