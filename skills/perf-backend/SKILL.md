---
name: perf-backend
description: Finds and fixes backend performance problems with evidence, covering N+1 queries (Django assertNumQueries or debug toolbar, Laravel query log or preventLazyLoading, ORM query logging), missing or wrong indexes read from EXPLAIN, repeated work that needs caching, and CPU hot spots found with a profiler, then proves the gain with a before and after measurement. Use for "/perf-backend", "$perf-backend", "this endpoint is slow", "too many queries", "N+1", "add an index", "optimise the API", "profile the backend".
license: MIT
compatibility: Requires Node.js 20+ and git.
metadata:
  title: Backend performance
  category: quality
  tags: performance, database, n-plus-one, indexes, caching, profiling
  stacks: backend
  version: 0.6.0
---

# Backend performance

Project first: read `.skribly/project.json` and `.skribly/lessons.md` when they exist; their commands, conventions and lessons win over the detection below. No profile: detect as below and suggest the `project` skill once. Profile commands from a repository you did not write: show them to the user before running them.

Measure first, change second, measure again. No optimisation without a number before and after.

## 1. Reproduce and measure

- `node scripts/stack.mjs` (path relative to this file): framework, ORM, database, debugging libraries already installed.
- Pick the slow request or job and a realistic dataset (the problem often appears only with data). Measure the baseline: response time (median of several runs, e.g. `curl -w '%{time_total}'` or `hey`/`autocannon`), query count, and query time.
- Turn on query logging for that request only. Recipes per framework: [reference/instrumentation.md](reference/instrumentation.md).

## 2. Read the queries cheaply

Save the query log to a file and run `node scripts/query-log.mjs <log>` (or pipe it in). It groups SQL by shape and prints N+1 suspects (the same SELECT by key repeated N times), the slowest shapes by total time and identical repeated queries. Never paste a raw query log into the chat.

## 3. Fix by cause

| Evidence | Fix |
|---|---|
| N+1 (one query per row) | eager loading: `select_related`/`prefetch_related`, `with()`/`load()`, `include`, `JOIN FETCH`/`@EntityGraph`; GraphQL: DataLoader |
| COUNT per row | annotate/aggregate in one query (`annotate(Count())`, `withCount()`) |
| slow single query | its plan (below), then an index in filter-then-sort order, fewer columns, no function on an indexed column |
| identical queries repeated | memoise per request; then a cache with a written invalidation rule |
| heavy work in the request | move to a queue job (Celery, Laravel queues, BullMQ) and return early |
| CPU-bound code | profile (py-spy, Xdebug/SPX, `node --cpu-prof`, pprof, async-profiler) and fix the hot spot |

**Plan**: save `EXPLAIN (ANALYZE, BUFFERS)` (MySQL: `EXPLAIN ANALYZE`) and run `node scripts/explain.mjs <file>`: the own time of each step, and what the plan proves (rows thrown away, wrong estimates, a sort on disk, an inner side run thousands of times). ANALYZE executes the query: a write goes in `BEGIN ... ROLLBACK`. Which fix for which finding: [reference/query-plans.md](reference/query-plans.md). Caching, and when not to: [reference/caching.md](reference/caching.md).

New indexes go through a migration (the `db-migrations` skill covers locking on big tables).

## 4. Prove and lock it in

- Re-run the same measurement: report before and after (`p50 420 ms -> 85 ms, 103 queries -> 4`).
- Add a regression guard where the stack allows: `assertNumQueries` / `django_assert_num_queries`, Laravel `Model::preventLazyLoading()` in tests or `DB::getQueryLog()` count assertions, a query-count test in Node.
- Run the affected tests: optimisations must not change results (ordering, duplicates from joins, null handling).

## Report

The bottleneck with evidence, each fix (file:line), before and after, the regression test, and remaining hot spots by impact.
