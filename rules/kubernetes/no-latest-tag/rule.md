---
id: kubernetes/no-latest-tag
title: "Pin container images to a version tag or digest, never :latest or no tag."
severity: high
versions: "1.25+"
applies: "*.yaml, *.yml"
check: '^\s*(-\s*)?image:\s*["'']?[^\s"'']+:latest["'']?\s*$'
skill: framework-guide
source: "Kubernetes docs: images"
url: https://kubernetes.io/docs/concepts/containers/images/
since: 0.3.0
---

## Why

The Kubernetes docs say to avoid the `:latest` tag in production: it is hard to track which version runs and to roll back. An image with no tag means `:latest`.

## Fix

Use a meaningful tag such as `v1.42.0`, or a digest (`image@sha256:...`) so every pod runs the same build; bump it in the manifest on each release.

## Examples

```yaml
# bad
image: ghcr.io/acme/api:latest
# good
image: ghcr.io/acme/api:1.42.0
```
