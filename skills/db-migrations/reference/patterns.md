# Zero-downtime migration patterns

## Add a required column (NOT NULL)

1. Release N: add the column as nullable (or with a constant default; Postgres 11+ and MySQL 8 add constant defaults without a rewrite).
2. Release N: code writes the new column for new rows.
3. Backfill old rows in batches.
4. Release N+1: enforce NOT NULL (Postgres: `ALTER TABLE t ADD CONSTRAINT c CHECK (col IS NOT NULL) NOT VALID; ALTER TABLE t VALIDATE CONSTRAINT c; ALTER TABLE t ALTER COLUMN col SET NOT NULL; ALTER TABLE t DROP CONSTRAINT c;`).

## Rename a column or table

Add new, dual-write (model property or trigger), backfill, switch reads, stop writing the old one, drop the old one in a later release. Django `db_column` or Laravel accessors can keep the code name stable meanwhile.

## Indexes without blocking writes

- Django (Postgres): `from django.contrib.postgres.operations import AddIndexConcurrently`; set `atomic = False` on the migration.
- Laravel (Postgres): `DB::statement('CREATE INDEX CONCURRENTLY IF NOT EXISTS idx ON t (col)')` with `public $withinTransaction = false;`. MySQL: `DB::statement('ALTER TABLE t ADD INDEX idx (col), ALGORITHM=INPLACE, LOCK=NONE')`.
- Prisma: edit the generated `migration.sql` to `CREATE INDEX CONCURRENTLY` (each statement outside a transaction is required; split into its own migration).
- Alembic: `with op.get_context().autocommit_block(): op.create_index('idx', 't', ['col'], postgresql_concurrently=True)`.
- Rails: `disable_ddl_transaction!` plus `add_index :t, :col, algorithm: :concurrently`.
- Flyway (Postgres): put `CREATE INDEX CONCURRENTLY` in its own script; Flyway runs it outside a transaction when configured (`executeInTransaction=false` script config).

## Foreign keys

```sql
ALTER TABLE orders ADD CONSTRAINT orders_user_fk FOREIGN KEY (user_id) REFERENCES users(id) NOT VALID;
ALTER TABLE orders VALIDATE CONSTRAINT orders_user_fk; -- separate migration, takes a lighter lock
```

## Backfill in batches

- Django: a management command or `RunPython` iterating `Model.objects.filter(new__isnull=True).order_by('pk')[:5000]` in a loop with `bulk_update`; `atomic = False` for long runs.
- Laravel: `Model::whereNull('new')->chunkById(5000, fn ($rows) => ...)` in a job or command.
- SQL: `UPDATE t SET new = old WHERE id IN (SELECT id FROM t WHERE new IS NULL LIMIT 5000)` repeated until zero rows.

## Drop a column or table

1. Release N: remove every code reference (Django: also `migrations.SeparateDatabaseAndState` or remove the field from the model first; Rails: `self.ignored_columns`).
2. Release N+1: drop it. Take a backup or snapshot first if the data might be needed.

## Change a column type

Prefer a new column with the new type plus backfill and switch. Safe in-place cases on Postgres: increasing `varchar(n)` length, `varchar` to `text`, removing a length limit.

## Locks and timeouts

- Postgres: `SET lock_timeout = '5s'; SET statement_timeout = '15min';` at the start of risky migrations; retry on timeout.
- MySQL: `SET SESSION lock_wait_timeout = 5;` and check `ALGORITHM`/`LOCK` support per operation.
- Check long-running transactions before deploying (`pg_stat_activity`), since DDL waits behind them and blocks everyone after it.
