# From a query plan to a fix

## Contents

- Get a plan worth reading
- A worked example
- Findings and fixes
- Which index
- After the fix

## Get a plan worth reading

- PostgreSQL: `EXPLAIN (ANALYZE, BUFFERS) <query>`; MySQL 8: `EXPLAIN ANALYZE <query>`. It runs the query: wrap a write in `BEGIN; ... ROLLBACK;`.
- With the values of a slow case and data of a real size. On ten rows every plan is a sequential scan, and rightly so.
- Run it twice: the first run reads from disk.

## A worked example

```
$ node scripts/explain.mjs plan.txt
explain: 815 ms in 4 step(s), planning 0.30 ms
own time, without the steps below it:
       470 ms   58%  Index Scan using customers_pkey on customers c  (rows 1, expected 1, loops 4200)
       310 ms   38%  Seq Scan on orders o  (rows 4200, expected 12)
     22.40 ms    3%  Sort  (rows 4200, expected 10)
      9.60 ms    1%  Nested Loop  (rows 4200, expected 10)
findings:
  many-loops  Index Scan using customers_pkey on customers c: ran 4200 times: each run is already an index lookup, so bring fewer rows to the join, or fix the wrong estimate that made the planner loop instead of hash
  filter-throws-away  Seq Scan on orders o: reads 1000000 rows to keep 4200: an index on the filtered column(s) (status = 'open'::text) would read only those
  wrong-estimate  Seq Scan on orders o: the planner expected 12 rows and got 4200, and every step above builds on it: ANALYZE the table; still wrong, extended statistics on columns that depend on each other
  sort-on-disk  Sort: the sort did not fit in memory (18432 kB on disk): an index in that order, fewer rows, or more work_mem for this query only
```

How to read it: the plan itself shows the nested loop with 790 ms, and people start there. Its own time is 9.60 ms; the rest is what lies below. The scan of `orders` reads a million rows for 4200, and because the planner expected 12, it chose to look up customers one at a time, 4200 times. One cause, three findings.

1. An index on `orders (status, created_at)`: the filter reads only open orders, already in the order the sort needs.
2. `ANALYZE orders`, so the planner knows how many are open. With the right estimate it may pick a hash join on its own.
3. Measure again. Raise `work_mem` only if a sort on disk is still there.

## Findings and fixes

| Finding | First | Then |
| --- | --- | --- |
| filter-throws-away | an index on the filtered columns | a partial index, when the filter is always the same rare value |
| full-scan | ask for less: fewer rows, fewer columns | a summary table for a report |
| wrong-estimate | `ANALYZE`; a function or cast on the column hides its statistics | extended statistics on columns that depend on each other |
| many-loops | an index on the join column of the inner side, if it has none | the wrong estimate; fewer rows before the join |
| sort-on-disk, hash-on-disk | an index in the wanted order; fewer rows before the sort | more memory for this one query |
| heap-fetches | `VACUUM` | more frequent autovacuum for this table |

No finding and still slow: the time is not in the plan. Look at the number of queries, waiting for a lock (`pg_stat_activity`), the size of the answer, the network.

## Which index

- Columns compared with `=` first, then the range, then the sort. `(status, created_at)` serves `status = ? ORDER BY created_at`; the reverse order does not.
- `(a, b)` serves `a` alone and not `b` alone. Check for an existing index to extend before adding one.
- `LIKE '%x%'`, `lower(email)` and a cast do not use a plain index: a trigram or full-text index, an index on the expression.
- A column with few values is worth an index only when you ask for the rare one.
- Every index slows each write and takes space. Name the query it is for; drop the ones the statistics show as never used, after a full business cycle.

## After the fix

The same query, the same values, the same data: numbers before and after. Then a query next to it that writes to the table, because that one paid. New indexes on a large table: the `db-migrations` skill.
