---
id: security/password-hashing
title: "Passwords are stored with Argon2id, scrypt or bcrypt, never with a plain or fast hash."
severity: critical
applies: "*.php, *.py, *.js, *.mjs, *.cjs, *.ts, *.jsx, *.tsx, *.rb, *.java, *.kt, *.cs, *.go"
check: '\bhash\(\s*["'']\s*(md5|sha1|sha256|sha512)["''].*\bpass(word|wd)?\b|\b(md5|sha1)\(.*\bpass(word|wd)?\b|\bhashlib\.(md5|sha1|sha224|sha256|sha384|sha512|new)\(.*\bpass(word|wd)?\b'
skill: security-audit
source: "OWASP Password Storage Cheat Sheet"
url: https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html
since: 0.3.0
---

## Why

MD5, SHA-1 and SHA-256 are built to be fast, so a leaked table of them is cracked at billions of guesses per second.

## Fix

Use the framework's password hasher (`password_hash`, Django's default hasher, `bcrypt`, `argon2`) with its defaults, and rehash on login when the cost changes.

## Examples

```php
// bad
$hash = hash('sha256', $password);
// good
$hash = password_hash($password, PASSWORD_ARGON2ID);
```
