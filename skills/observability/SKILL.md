---
name: observability
description: Makes a running system answer "is it broken, for whom, and why" - structured logs with a request id and without personal data, the few metrics that matter, traces across services, service level objectives with an error budget, and alerts a person can act on. Finds secrets in logs and swallowed errors in the code. Use for "/observability", "$observability", "add logging to this", "what should we monitor", "set up alerts", "define an SLO", "we did not notice it was down", "our logs are useless". Not for finding one bug (debug) or a slow query (perf-backend).
license: MIT
compatibility: Requires Node.js 20+ and git.
metadata:
  title: Logs, metrics, traces and alerts
  category: quality
  tags: logging, metrics, tracing, alerts, slo
  stacks: backend
  version: 0.6.0
---

# Observability

Project first: read `.skribly/project.json` and `.skribly/lessons.md` when they exist; their commands, conventions and lessons win over guesses. No profile: suggest the `project` skill once.

Start from the question somebody asks at night, not from the tool. What answers no question is not recorded.

## 1. What is there

- Logger, metrics and tracing libraries in use (OpenTelemetry, Prometheus client, Sentry, the framework's logger). Extend them; a new service or a paid one is the user's decision.
- `node scripts/log-audit.mjs [paths | --all] [--base <ref>]` (path relative to this file): secrets or whole requests in logs, errors that disappear or are logged twice, values glued into messages, calls per level. Fix high hits first.

## 2. Name the promises

The 1 to 3 things users came for ("an order can be placed") and for each what is good, measured where the user feels it: share of requests that succeed, share faster than a limit. `node scripts/slo.mjs 99.9 --requests <n> --failed <n>` turns a target into minutes and failed requests per month, and into alert thresholds. The person picks the target.

## 3. Record

| Signal | For | Rule |
|---|---|---|
| metrics | is it broken? | per entry point: rate, errors, duration; per resource: use, queue, errors. No user id as a label |
| traces | where? | one span per call that leaves the process, the context passed on in headers and in queue messages |
| logs | why? | one structured line per request and per failure, with the request id, the ids concerned, the outcome |

Fields, levels, what never goes in, and code per stack: [reference/what-to-record.md](reference/what-to-record.md).

## 4. Alert

Page a person only when users are hurt now and somebody can do something. Every alert has a first step written down. Everything else is a ticket or a chart. Burn-rate rules, dashboards and jobs that silently stop: [reference/alerts.md](reference/alerts.md).

## 5. Prove it

Break it on purpose, locally or on staging: stop the database, make a call fail. Then answer from the signals alone: what, for whom, since when, why. An answer that needs the code is a missing field. The alert fires, and stops.

## Rules

- Never a password, token, card number or whole body in a log; personal data only when needed, and then its lifetime is stated.
- Never change production settings or send test alerts to people without the user's OK.

## Report

The promises with their targets, what is recorded where (file:line), the alerts with their first step, the drill and what it could not answer.
