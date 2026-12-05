---
id: kubernetes/removed-apis
title: "Use the served API versions: policy/v1 for PodDisruptionBudget, autoscaling/v2 for HorizontalPodAutoscaler, apps/v1 for workloads."
severity: critical
versions: "1.25+"
applies: "*.yaml, *.yml"
check: '^\s*apiVersion:\s*(policy/v1beta1|autoscaling/v2beta[12]|extensions/v1beta1|apps/v1beta[12])\s*$'
skill: framework-guide
source: "Kubernetes deprecated API migration guide"
url: https://kubernetes.io/docs/reference/using-api/deprecation-guide/
since: 0.3.0
---

## Why

Removed API versions are no longer served: `policy/v1beta1` PodDisruptionBudget since 1.25, `autoscaling/v2beta2` HorizontalPodAutoscaler since 1.26, `extensions/v1beta1` and `apps/v1beta2` workloads since 1.16. A manifest that still names them fails to apply.

## Fix

Change `apiVersion` to the stable version from the deprecated API migration guide and apply its field changes (for example `autoscaling/v2` uses `target.averageUtilization` with `target.type: Utilization`); `kubectl api-resources` lists what the cluster serves.

## Examples

```yaml
# bad
apiVersion: policy/v1beta1
kind: PodDisruptionBudget
# good
apiVersion: policy/v1
kind: PodDisruptionBudget
```
