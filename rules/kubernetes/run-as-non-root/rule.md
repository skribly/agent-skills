---
id: kubernetes/run-as-non-root
title: "Run containers as non-root with allowPrivilegeEscalation set to false."
severity: high
versions: "1.25+"
applies: "*.yaml, *.yml"
review-only: "The bad case is a missing `securityContext`, which may also be set for the whole pod."
skill: framework-guide
source: "Kubernetes Pod Security Standards"
url: https://kubernetes.io/docs/concepts/security/pod-security-standards/
since: 0.3.0
---

## Why

The restricted Pod Security Standard requires `runAsNonRoot: true` and `allowPrivilegeEscalation: false`; a namespace that enforces it rejects pods without them, and a root container widens the damage of any escape.

## Fix

Set `securityContext.runAsNonRoot: true` on the pod or container, `allowPrivilegeEscalation: false` and `capabilities.drop: ["ALL"]` on each container, and `seccompProfile.type: RuntimeDefault`; build the image with a non-root user.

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
    securityContext:
      runAsNonRoot: true
      allowPrivilegeEscalation: false
      capabilities: { drop: ["ALL"] }
      seccompProfile: { type: RuntimeDefault }
```
