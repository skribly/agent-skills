---
id: postgres/scram-not-md5
title: "PostgreSQL 18 passwords and `pg_hba.conf` entries use `scram-sha-256`, not the deprecated `md5`."
severity: high
versions: "18+"
applies: "pg_hba.conf, postgresql.conf, *.conf, *.sql, compose*.yml, compose*.yaml, docker-compose*.yml, docker-compose*.yaml"
check: '^\s*(host\w*|local)\s.*\smd5\s*$|password_encryption\s*=\s*''?md5|AUTH_METHOD\s*[=:]\s*["'']?md5'
skill: framework-guide
source: "PostgreSQL 18, password authentication"
url: https://www.postgresql.org/docs/18/auth-password.html
since: 0.4.0
---

## Why

MD5 password support is deprecated in 18 and will be removed in a later major; setting an MD5 password now warns, and an MD5 hash stolen from the server is enough to sign in.

## Fix

Set `password_encryption = 'scram-sha-256'`, have each role set its password again, then change the `pg_hba.conf` methods to `scram-sha-256` (and `POSTGRES_HOST_AUTH_METHOD` in a container).

## Examples

```conf
# bad
host  all  all  10.0.0.0/8  md5
# good
host  all  all  10.0.0.0/8  scram-sha-256
```
