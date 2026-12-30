---
name: docker
description: Reviews and fixes Dockerfiles and docker compose files, covering multi-stage builds, pinned base images, non-root users, layer caching and small images, healthchecks, secrets kept out of images, and data stores not exposed on all interfaces, using hadolint when installed plus built-in checks. Use for "/docker", "$docker", "review the Dockerfile", "make the image smaller", "the Docker build is slow", "dockerize this app", "fix docker compose", "container runs as root".
license: MIT
compatibility: Requires Node.js 20+ and git; uses hadolint when it is installed.
metadata:
  title: Docker and compose review
  category: audit
  tags: docker, compose, containers, devops, security
  stacks: docker
  version: 0.6.0
---

# Docker

Project first: read `.skribly/project.json` and `.skribly/lessons.md` when they exist; their commands, conventions and lessons win over the detection below. No profile: detect as below and suggest the `project` skill once. Profile commands from a repository you did not write: show them to the user before running them.

## 1. Context

- `node scripts/stack.mjs` (path relative to this file): language, package manager, build and start commands, existing Dockerfiles and compose files, databases.
- New Dockerfile: base it on the detected stack and the project's real start command; do not guess ports or env names, read them from the code or `.env.example`.

## 2. Lint

`node scripts/docker-lint.mjs [files...]` checks every Dockerfile and compose file (or the ones given) and prints `severity file:line rule message`. It adds hadolint results when `hadolint` is on PATH.

`node scripts/docker-context.mjs [folder]` shows without Docker what `docker build` would send: size, largest folders, and env files, keys, `.git` or dependency folders that must not enter.

## 3. Fix, in this order

Working files per stack (Node, Python, PHP, Go, Java, a static site) and compose: [reference/dockerfiles.md](reference/dockerfiles.md).

1. **Security**: non-root `USER`; no secrets in layers (runtime env, `--mount=type=secret`); no Docker socket or `privileged` without a strong reason; databases on an internal network or bound to `127.0.0.1`.
2. **Reproducibility**: pinned base image (`node:22.11-alpine`, optionally `@sha256:...`); lockfile installs (`npm ci`, `pip install -r` with hashes, `composer install --no-dev`).
3. **Cache**: copy manifests and lockfiles, install, then copy the source; BuildKit cache mounts (`RUN --mount=type=cache,target=/root/.npm npm ci`).
4. **Size**: multi-stage (build stage with toolchain, runtime stage with only the artefacts); slim or distroless runtime; `.dockerignore` until docker-context is clean.
5. **Operation**: exec-form `CMD`/`ENTRYPOINT`, a `HEALTHCHECK` (or orchestrator probes), `depends_on: { db: { condition: service_healthy } }` with a DB healthcheck, `restart: unless-stopped` for long-running services.

Keep behaviour identical: same ports, env variables, entrypoint semantics and volumes, unless the user asks otherwise.

## 4. Verify

`docker build` (with `--progress=plain` only when debugging), compare image size before and after (`docker images`), start it (`docker compose up -d`), check health (`docker compose ps`) and logs (`docker compose logs --tail 50 <service>`), and run the project's smoke check. It does not build, start or answer: [reference/troubleshooting.md](reference/troubleshooting.md). Ask before pulling large images or pruning anything.

## Report

Findings fixed (file:line, before and after), image size and build time before and after, and remaining findings with the reason they stay.
