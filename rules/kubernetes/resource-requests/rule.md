---
id: kubernetes/resource-requests
title: "Give every container CPU and memory requests and a memory limit."
severity: high
versions: "1.25+"
applies: "*.yaml, *.yml"
review-only: "The bad case is a missing `resources` block, which no line shows."
skill: framework-guide
source: "Kubernetes docs: resource management for pods and containers"
url: https://kubernetes.io/docs/concepts/configuration/manage-resources-containers/
since: 0.3.0
---

## Why

The scheduler places pods by their requests; a container without them can land on a full node and be evicted first under pressure, and one without a memory limit can take memory from its neighbours.

## Fix

Set `resources.requests.cpu`, `resources.requests.memory` and `resources.limits.memory` from measured use; a limit without a request copies the limit as the request.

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
    resources:
      requests: { cpu: 250m, memory: 256Mi }
      limits: { memory: 512Mi }
```
