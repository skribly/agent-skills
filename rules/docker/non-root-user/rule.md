---
id: docker/non-root-user
title: "The final image stage switches to a non-root `USER`."
severity: high
applies: "Dockerfile, *.dockerfile, Containerfile"
review-only: "The bad case is a missing `USER` in the final stage, and earlier stages may run as root on purpose."
skill: docker
source: "Docker docs, building best practices, USER"
url: https://docs.docker.com/build/building/best-practices/#user
since: 0.3.0
---

## Why

A process running as root inside the container turns any code execution bug into root on the container, and a mount or a kernel flaw can reach the host.

## Fix

Create a user in the image (or use the one the base image ships, such as `node`) and add `USER` before `CMD`. Files the app writes need that owner.

## Examples

```dockerfile
# bad: no USER, runs as root
FROM node:24-alpine
CMD ["node", "server.js"]
# good
FROM node:24-alpine
USER node
CMD ["node", "server.js"]
```
