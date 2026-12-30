# A backfill that can be stopped

## Order

1. The code writes the new column for every new and changed row. Released first; otherwise the backfill never ends.
2. The backfill fills the old rows in batches.
3. A count proves that nothing is left.
4. The constraint, then the reading code, then, a release later, the end of the old column.

## The loop

Walk the primary key; do not search for empty rows from the start again, and do not use OFFSET: both get slower with every batch.

```sql
-- :last starts at 0; repeat until no row comes back
WITH batch AS (
  SELECT id FROM orders WHERE id > :last ORDER BY id LIMIT 5000
), done AS (
  UPDATE orders o SET total_minor = round(o.total * 100)
  FROM batch b WHERE o.id = b.id AND o.total_minor IS NULL
  RETURNING o.id
)
SELECT max(id) AS last, count(*) AS seen FROM batch;
```

| Property | How |
| --- | --- |
| can run twice | `AND total_minor IS NULL`: it never overwrites a newer value |
| can be stopped | each batch is its own transaction; print or store `last` |
| does not hurt | a batch takes well under a second; a short pause between; watch the lag of the replicas |
| is seen | print batches, rows, the last id; stop on the first error |

A trigger or `updated_at` hook that fires on the update: decide whether it should.

## Prove it

```sql
SELECT count(*) FROM orders WHERE total_minor IS NULL;                       -- 0
SELECT count(*) FROM orders WHERE total_minor <> round(total * 100);         -- 0
SELECT count(*), sum(total_minor) FROM orders;                               -- the same as before, in the new unit
```

Rows that cannot be converted (a NULL, a text that is no number) are listed for the person. Never invent a value for them.

## A worked change: money from float to whole minor units

| Release | Migration | Code |
| --- | --- | --- |
| N | add `total_minor bigint` | writes both columns, reads the old one |
| N, afterwards | the backfill, then the three counts | |
| N+1 | CHECK (total_minor IS NOT NULL) NOT VALID, VALIDATE | reads the new one, still writes both |
| N+2 | drop `total`, after a backup | writes only the new one |

Each release can be rolled back to the one before without losing an order. That is what the extra column buys.

## When it goes wrong

- Rows are missing afterwards: the code of step 1 was not live on every server, or a job writes past it.
- The database slows down: smaller batches, longer pauses; look for an index that every update must maintain.
- It must be undone: the old column is still there and still written. Until N+2, going back is a release, not a restore.
