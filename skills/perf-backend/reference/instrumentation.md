# Instrumentation per stack

## Django / DRF

- Per test: `with self.assertNumQueries(4):` or pytest `django_assert_num_queries(4)`.
- Ad hoc: `from django.db import connection, reset_queries` with `DEBUG=True`; `print(len(connection.queries))`; or log SQL with
  `LOGGING = {'version': 1, 'handlers': {'f': {'class': 'logging.FileHandler', 'filename': 'sql.log'}}, 'loggers': {'django.db.backends': {'level': 'DEBUG', 'handlers': ['f']}}}`
  then `node query-log.mjs sql.log`.
- Tools: django-debug-toolbar (SQL panel, duplicates), django-silk (per-request profiles), `nplusone` (raises on lazy loads in dev).
- Fixes: `select_related` (FK, one-to-one), `prefetch_related` + `Prefetch(queryset=...)` (reverse FK, M2M), `only()`/`defer()`, `annotate()`, `values_list` for ids, `bulk_create`/`bulk_update`; DRF: build the queryset in `get_queryset()` with the prefetches the serializer needs.

## Laravel

- Log for one request: `DB::enableQueryLog(); ... ; file_put_contents(storage_path('logs/queries.json'), json_encode(DB::getQueryLog()));`
  then `node query-log.mjs storage/logs/queries.json`.
- Listener: `DB::listen(fn ($q) => Log::channel('single')->debug($q->sql, ['ms' => $q->time]))` in a service provider (dev only).
- Guard: `Model::preventLazyLoading(! app()->isProduction());` in `AppServiceProvider::boot()` turns N+1 into exceptions during development and tests.
- Tools: Laravel Debugbar, Telescope (queries tab, slow query threshold), Clockwork.
- Fixes: `with()`, `load()`, `withCount()`, `withSum()`, `chunkById()` for batches, `select()` needed columns, `Cache::remember()`.

## Node

- Prisma: `new PrismaClient({ log: [{ emit: 'event', level: 'query' }] })` and `prisma.$on('query', e => console.log(`${e.query} [${e.duration} ms]`))`; fixes: `include`/`select`, `relationLoadStrategy: 'join'`.
- TypeORM: `logging: ['query']`, `maxQueryExecutionTime`; fixes: `relations`, query builder joins.
- Sequelize: `logging: (sql, ms) => ...` with `benchmark: true`; fixes: `include`.
- GraphQL resolvers: DataLoader per request.
- CPU: `node --cpu-prof app.js` (open in Chrome DevTools), `npx clinic doctor -- node app.js`.

## Java / Kotlin (Spring, Hibernate)

- `spring.jpa.properties.hibernate.generate_statistics=true`, `logging.level.org.hibernate.SQL=DEBUG`; datasource-proxy or p6spy for timings.
- Fixes: `JOIN FETCH`, `@EntityGraph`, `@BatchSize`, DTO projections; profiling with async-profiler or JFR.

## Go

- `database/sql` with a logging driver wrapper (e.g. sqlhooks) or the ORM's logger (GORM `Logger.LogMode(logger.Info)`).
- CPU and allocations: `net/http/pprof`, `go test -bench . -cpuprofile cpu.out`, `go tool pprof`.

## Database side

- PostgreSQL: `EXPLAIN (ANALYZE, BUFFERS) <query>`; `pg_stat_statements` for the top queries by total time; `auto_explain` for slow ones; `log_min_duration_statement = 200` to log slow statements (feed the log to query-log.mjs).
- MySQL: `EXPLAIN ANALYZE <query>` (8.0.18+), slow query log (`long_query_time`), `performance_schema.events_statements_summary_by_digest`.
- Index rules of thumb: equality columns first, then range, then sort; covering indexes for hot read paths; check `rows` estimates vs actual; every extra index slows writes.
