---
id: docker/secrets-not-in-build-args
title: "A secret reaches a build through a secret mount, never through `ARG`, `ENV` or `COPY`."
severity: critical
applies: "Dockerfile, *.dockerfile, Containerfile"
check: '^\s*(ARG|ENV)\s+[A-Z_]*(PASSWORD|SECRET|TOKEN|API_KEY)[A-Z_]*\b'
skill: docker
source: "Docker docs, build secrets"
url: https://docs.docker.com/build/building/secrets/
since: 0.3.0
---

## Why

Build arguments and environment values stay in the image metadata and history, and a copied file stays in its layer even when a later step deletes it.

## Fix

Pass it with `docker build --secret id=npmrc,src=.npmrc` and read it in `RUN --mount=type=secret,id=npmrc`; it never lands in a layer.

## Examples

```dockerfile
# bad
ARG NPM_TOKEN
RUN echo "//registry.npmjs.org/:_authToken=$NPM_TOKEN" > .npmrc && npm ci
# good
RUN --mount=type=secret,id=npmrc,target=/root/.npmrc npm ci
```
