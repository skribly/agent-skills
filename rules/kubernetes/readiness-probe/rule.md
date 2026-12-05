---
id: kubernetes/readiness-probe
title: "Give serving containers a readiness probe, and a liveness probe that checks only the process itself."
severity: medium
versions: "1.25+"
applies: "*.yaml, *.yml"
review-only: "The bad case is a missing probe, and only serving containers need one."
skill: framework-guide
source: "Kubernetes docs: liveness, readiness and startup probes"
url: https://kubernetes.io/docs/tasks/configure-pod-container/configure-liveness-readiness-startup-probes/
since: 0.3.0
---

## Why

Without a readiness probe a pod gets traffic as soon as it starts, before it can answer; a liveness probe that checks a database restarts healthy pods when the database is slow.

## Fix

Add `readinessProbe` (an HTTP check of the app being ready), a `livenessProbe` on a cheap endpoint, and a `startupProbe` for slow starts instead of a long `initialDelaySeconds`.

## Examples

```yaml
# bad
containers:
  - name: api
    image: ghcr.io/acme/api:1.42.0
# good
containers:
  - name: api
    image: ghcr.io/acme/api:1.42.0
    readinessProbe:
      httpGet: { path: /ready, port: 8080 }
    livenessProbe:
      httpGet: { path: /healthz, port: 8080 }
```
