# What to record

## Contents

- One line per request
- Levels
- What never goes in
- Metrics
- Traces
- Code per stack
- A worked example

## One line per request

Structured (JSON), one event per line, a constant message, everything that varies in fields:

```json
{"time":"2026-05-04T12:02:11.482Z","level":"error","msg":"order_create_failed","request_id":"01J9","route":"POST /orders","status":502,"duration_ms":3012,"customer_id":"c_81","dependency":"payments","error":"timeout after 3000 ms"}
```

| Field | Because |
| --- | --- |
| `request_id`, taken from the incoming header or made here, passed on, returned to the caller | one search shows the whole story; support can ask for it |
| `route` as the pattern, not the address | addresses hold ids and cannot be grouped |
| `status`, `duration_ms`, `error` | broken, slow, why |
| ids of what is concerned | for whom |
| `version` of the release | since when |

One rich line at the end of the request beats ten small ones on the way.

## Levels

- `error`: something failed for a user, or will unless somebody acts. A wrong password is not an error.
- `warn`: handled, but worth counting (a retry, a fallback).
- `info`: what happened: requests, jobs, state changes.
- `debug`: off in production, can be switched on without a release.

Log an error once, where it is handled, with its stack and its cause. Logged and thrown again it shows up three times and looks like three problems.

## What never goes in

Passwords, tokens, cookies, `Authorization`, card numbers, whole bodies, whole user objects, addresses with a token in them. Name the fields you want; a list of fields to hide always misses the new one. Personal data that must be there: an id instead of a name, and a lifetime for the log.

## Metrics

- Per entry point: requests, failures, duration as a histogram (never an average: it hides the slow ones).
- Per resource with a limit (pool, queue, disk, workers): how full, how many wait, how many were refused.
- Per job: last success as a time, duration, items done.
- Per promise of the business: orders placed. When it falls to zero and everything else is green, this one tells you.

A label has a small, known set of values. An id, an address or an e-mail as a label creates a series per user, and the bill or the server gives in.

## Traces

- One span per request, query, call to another service, message; a name with the pattern, not the id.
- The context goes along in `traceparent`, and also in the message of a queue, or the story ends there.
- Keep all failed and slow traces and a small part of the rest.
- Put the trace id in the log line: that is the bridge between "where" and "why".

## Code per stack

| Stack | Logger | Request id |
| --- | --- | --- |
| Node.js | pino, or what is there; `logger.child({ request_id })` | `AsyncLocalStorage` in a middleware |
| Python | structlog, or `logging` with a JSON formatter | `contextvars` in a middleware |
| Laravel | Monolog with the JSON formatter; `Log::withContext([...])` | a middleware |
| Spring | Logback or Log4j2 with a JSON encoder | MDC, cleared at the end |
| Go | `log/slog` with the JSON handler | `context.Context` |
| .NET | `ILogger` with message templates | `BeginScope` |

Traces: the OpenTelemetry SDK of the language instruments the framework, HTTP and the database without code of your own. Check that it does before writing spans by hand.

## A worked example

```
$ node scripts/log-audit.mjs --all
log-audit: 3 file(s) [all], console 1; 2 finding(s)
high   src/server.mjs:5  whole-object-in-log  a whole request or user goes to the log, with its headers and fields: name the fields you need
high   src/server.mjs:6  swallowed-error  the error disappears: handle it, log it, or let it rise
```

Before:

```js
console.log('order', req.body);
try { res.status(201).json({ total: total(req.body.items) }); } catch (e) {}
```

After:

```js
try {
  const sum = total(req.body.items);
  req.log.info({ items: req.body.items.length, total: sum }, 'order_created');
  res.status(201).json({ total: sum });
} catch (err) {
  next(err);
}
```

The error handler logs once, with `err`, the route and the request id, and the customer gets an answer.
