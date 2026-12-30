# What locks what

Two costs: how strong the lock is, and how long it is held. A strong lock for a millisecond is fine, except that it first waits for every open transaction on the table, and everybody else waits behind it. That is why `lock_timeout` belongs in front of each of these.

## Contents

- PostgreSQL
- MySQL 8 (InnoDB)
- SQLite
- Can this statement go out as it is?

## PostgreSQL

| Statement | Blocks | How long | Instead |
| --- | --- | --- | --- |
| ADD COLUMN, nullable or with a constant default | reads and writes | an instant | |
| ADD COLUMN with a volatile default (`gen_random_uuid()`, `random()`) | reads and writes | rewrites the table | add it empty, set the default, backfill |
| CREATE INDEX | writes | the whole build | CREATE INDEX CONCURRENTLY, outside a transaction |
| DROP INDEX | reads and writes | an instant, after waiting | DROP INDEX CONCURRENTLY |
| SET NOT NULL | reads and writes | reads the whole table | CHECK (c IS NOT NULL) NOT VALID, VALIDATE, then SET NOT NULL, which trusts the check (version 12 and later) |
| ADD FOREIGN KEY | writes on both tables | checks every row | NOT VALID, then VALIDATE CONSTRAINT as its own step |
| ADD CHECK | reads and writes | checks every row | the same two steps |
| ADD UNIQUE or PRIMARY KEY | reads and writes | builds an index | a unique index CONCURRENTLY, then ADD CONSTRAINT ... USING INDEX |
| ALTER COLUMN TYPE | reads and writes | usually rewrites the table | a new column; free: a longer `varchar`, `varchar` to `text` |
| DROP COLUMN, RENAME | reads and writes | an instant | the lock is harmless, the old application version is not |
| ALTER TYPE ... ADD VALUE | nothing that matters | an instant | the new value cannot be used in the same transaction |

A failed CONCURRENTLY leaves an index marked invalid: it costs writes and answers nothing. Find it (`SELECT indexrelid::regclass FROM pg_index WHERE NOT indisvalid`), drop it, build again. `IF NOT EXISTS` would skip over it.

## MySQL 8 (InnoDB)

| Statement | Behaviour |
| --- | --- |
| ADD COLUMN | INSTANT (at the end since 8.0.12, anywhere since 8.0.29) |
| ADD INDEX | INPLACE, reads and writes go on; replicas repeat the whole build |
| MODIFY to another type | COPY: writes wait until it is finished; use gh-ost or pt-online-schema-change |
| a longer VARCHAR | INPLACE while the length stays on the same side of 255 bytes |
| ADD FOREIGN KEY | COPY, unless `foreign_key_checks` is off, and then nothing is checked |
| any of them | waits for every open transaction on the table, and new queries queue behind it |

Write `ALGORITHM=INPLACE, LOCK=NONE` (or `ALGORITHM=INSTANT`) in the statement: it fails when the engine cannot keep the promise, instead of quietly copying the table. DDL cannot be rolled back: one statement per migration.

## SQLite

One writer at a time for the whole file. What ALTER cannot do needs a new table, a copy, a drop and a rename in one transaction with foreign keys off: let the framework's tool write it, and check `PRAGMA foreign_key_check` afterwards.

## Can this statement go out as it is?

| | small table | large table |
| --- | --- | --- |
| an instant, and the old version still works | yes, with `lock_timeout` | yes, with `lock_timeout`, at a quiet hour |
| reads or rewrites every row | yes | no: the way in the last column |
| the old version breaks (rename, drop, new NOT NULL) | no: expand, then contract | no: expand, then contract |

What the linter says about a file that ignores all of this:

```
migration-lint: 1 migration file(s), 6 finding(s)
high   migrations/002.sql:1  index-locks  CREATE INDEX locks writes on Postgres: use CREATE INDEX CONCURRENTLY (outside a transaction)
high   migrations/002.sql:4  rewrite-default  a volatile default is computed for every row, so the table is rewritten under an exclusive lock: add the column without it, set the default, backfill in batches
medium migrations/002.sql:2  set-not-null  SET NOT NULL scans the whole table under lock: add CHECK (col IS NOT NULL) NOT VALID, VALIDATE, then SET NOT NULL
medium migrations/002.sql:3  fk-validate  adding a FOREIGN KEY validates all rows under lock: ADD ... NOT VALID, then VALIDATE CONSTRAINT separately
medium migrations/002.sql:6  drop-index-locks  DROP INDEX takes an exclusive lock on Postgres: DROP INDEX CONCURRENTLY, outside a transaction
medium migrations/002.sql:5  unique-locks  builds its index under an exclusive lock: CREATE UNIQUE INDEX CONCURRENTLY first, then ADD CONSTRAINT ... USING INDEX
```
