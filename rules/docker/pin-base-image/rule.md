---
id: docker/pin-base-image
title: "A base image is pinned to a version tag or digest, never `latest`."
severity: medium
applies: "Dockerfile, *.dockerfile, Containerfile, compose.yaml, docker-compose.yml"
check: '^\s*FROM\s+(--platform=\S+\s+)?\S+:latest\b|^\s*image:\s*["'']?\S+:latest\b'
skill: docker
source: "Docker docs, building best practices, pin base image versions"
url: https://docs.docker.com/build/building/best-practices/#pin-base-image-versions
since: 0.3.0
---

## Why

`latest` or a bare name changes under you: the same commit builds a different image tomorrow, and a major upgrade lands without a review.

## Fix

Pin a tag with the major and minor (`python:3.13-slim`), or a digest (`@sha256:...`) where builds must be exact, and let Dependabot or Renovate propose updates.

## Examples

```dockerfile
# bad
FROM python
FROM node:latest
# good
FROM python:3.13-slim
```
