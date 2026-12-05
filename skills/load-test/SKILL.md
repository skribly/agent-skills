---
name: load-test
description: Plans, writes and runs load tests with k6 (or autocannon or Locust) from a short smoke run up to load, stress and spike profiles, with explicit thresholds for latency percentiles and error rate, then reads the results through a condensed summary and points to the bottleneck. Use for "/load-test", "$load-test", "load test this endpoint", "how many users can it handle", "stress test", "k6 script", "check performance under load" before a launch or after a performance fix.
license: MIT
compatibility: Requires Node.js 20+; reads k6 or autocannon results, the load tool itself belongs to the project.
metadata:
  title: Load testing
  category: quality
  tags: performance, k6, load-testing, autocannon
  stacks: backend
  version: 0.4.0
---

# Load test

Project first: read `.skribly/project.json` and `.skribly/lessons.md` when they exist; their commands, conventions and lessons win over the detection below. No profile: detect as below and suggest the `project` skill once. Profile commands from a repository you did not write: show them to the user before running them.

## Safety first

- Target: local, staging or a dedicated environment. Never production, a shared database or a third-party API without explicit written approval in this conversation.
- Use test accounts and test data. Writes create real rows: plan cleanup.
- Always start with the smoke profile (2 VUs, 30 s) and confirm it is green before anything heavier.

## 1. Plan (show it, get OK)

- Goal and budget: e.g. "p95 < 500 ms and < 1% errors at 20 concurrent users on GET /api/orders".
- Scenario: the 1-3 requests that matter, with realistic think time and data (ids from a fixture, not one hot row).
- Tool: k6 by default (`k6 version`); autocannon (`npx autocannon`) for a single quick endpoint; Locust if the team writes Python. Missing tool: tell the user how to install it; do not install it yourself.

## 2. Write

Start from [templates/k6-script.js](templates/k6-script.js): profiles `smoke`, `load`, `stress` and `spike`, thresholds, login once in `setup()`, tags per request, `check()` on status and body. Put the script in the project (e.g. `tests/load/`), credentials only from `-e` env variables.

## 3. Run and read

- `k6 run -e BASE_URL=... -e PROFILE=smoke tests/load/orders.js --summary-export=k6-summary.json`
- autocannon: `npx autocannon -c 20 -d 30 -j http://localhost:8000/api/orders > ac.json`
- Then `node scripts/load-summary.mjs <k6-summary.json|ac.json>` (path relative to this file): requests and throughput, p50/p90/p95/p99/max, error rate, threshold pass or fail, failing checks. Never paste the full k6 output.
- Step up one profile at a time; stop when a threshold fails and investigate before pushing harder.

## 4. Find the bottleneck

Correlate with the server while the test runs: CPU and memory, DB connections and slow queries (the `perf-backend` skill), worker or thread pool saturation, rate limits, cache hit rate. One change per re-run, same profile, compare p95 and error rate.

## Report

Environment and profile, thresholds with results, the summary line, the bottleneck found (with evidence), and the recommended next step. Remove generated test data if the user wants.
