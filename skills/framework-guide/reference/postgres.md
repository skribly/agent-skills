# PostgreSQL: rules

Generated from `rules/postgres/` by `agent-skills manifest --write`; change the rule files, not this one.

- **postgres/scram-not-md5** (high, 18+): PostgreSQL 18 passwords and `pg_hba.conf` entries use `scram-sha-256`, not the deprecated `md5`. Fix: Set `password_encryption = 'scram-sha-256'`, have each role set its password again, then change the `pg_hba.conf` methods to `scram-sha-256` (and `POSTGRES_HOST_AUTH_METHOD` in a container). [source](https://www.postgresql.org/docs/18/auth-password.html)
- **postgres/generated-column-kind** (medium, 18+): A PostgreSQL 18 generated column says `STORED` or `VIRTUAL` instead of relying on the default. Fix: Write `STORED` when the value should be computed on write and kept (for example to index it or to use a user-defined function), and `VIRTUAL` when computing it on read is the intent. [source](https://www.postgresql.org/docs/18/ddl-generated-columns.html)
- **postgres/uuidv7-keys** (low, 18+): A UUID key that PostgreSQL 18 generates uses `uuidv7()` unless its creation time must stay hidden. Fix: Use `DEFAULT uuidv7()` for new keys; keep `uuidv4()` (or `gen_random_uuid()`) where the key is shown to people and must not reveal when the row was made. [source](https://www.postgresql.org/docs/18/functions-uuid.html)
