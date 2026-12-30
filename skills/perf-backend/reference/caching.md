# Caching, last

A cache hides a slow thing and adds a wrong thing. First make it fast; cache what stays slow, is read far more often than it changes, and may be old for a while.

## Answer these before writing code

1. How old may it be? "Never" means no cache, or one that is updated in the same transaction.
2. What exactly makes it wrong? List every write that changes it. If the list is long or unknown, use a short lifetime instead of invalidation.
3. What is in the key? Everything the result depends on: user or role, language, currency, filters, version of the format. A missing part shows one customer another one's data.
4. What happens when it is empty, and when the cache is down?

## Where

| Place | Good for | Danger |
| --- | --- | --- |
| within one request | the same lookup repeated | none worth naming |
| memory of the process | small, rarely changing settings | every process has its own truth |
| a shared cache | expensive results many requests share | invalidation, a stampede, its own failures |
| HTTP (`ETag`, `Cache-Control`) | public GETs, files with a hash in the name | a private answer in a shared cache: `private` or `no-store` |
| a table or materialized view | reports | who refreshes it, and who notices when it stops |

## Failure cases

- **Stampede**: a popular key expires and a hundred requests compute it at once. One computes under a lock, the others get the old value; add a random part to the lifetime.
- **Stale after a write**: the value was read before the write and stored after it. Delete after the commit, not before it.
- **An error is cached**: store only good answers, or errors for seconds.
- **It grows for ever**: a limit and a lifetime on every key.

## Prove it

Before and after with a cold and a warm cache, the hit rate, and one test that changes the data and sees the change within the time you promised.
