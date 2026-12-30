---
name: ci-setup
description: Creates or fixes CI pipelines (GitHub Actions or GitLab CI) for the detected stack with lint, type check, tests with real service databases, build, dependency caching, a matrix only where it pays, concurrency, timeouts and secrets hygiene, and reviews existing workflows for script injection, pull_request_target misuse and unpinned actions. Use for "/ci-setup", "$ci-setup", "set up CI", "add GitHub Actions", "fix the pipeline", "CI is slow", "add GitLab CI", "secure our workflows".
license: MIT
compatibility: Requires Node.js 20+ and git; uses actionlint when it is installed.
metadata:
  title: CI pipeline setup
  category: workflow
  tags: ci, github-actions, gitlab-ci, devops, security
  version: 0.6.0
---

# CI setup

Project first: read `.skribly/project.json` and `.skribly/lessons.md` when they exist; their commands, conventions and lessons win over the detection below. No profile: detect as below and suggest the `project` skill once. Profile commands from a repository you did not write: show them to the user before running them.

## 1. Detect

- `node scripts/stack.mjs` (path relative to this file): projects and their language versions, package managers, lint/type/test/build commands, databases and existing CI files.
- Existing pipeline: fix and extend it; never replace a working pipeline wholesale without asking.
- Read the commands the developers actually run (package scripts, Makefile, composer scripts) and use exactly those in CI.

## 2. Review what exists

`node scripts/ci-lint.mjs` (runs `actionlint` too when installed) reports: missing `permissions`, `${{ github.event.* }}` injected into `run:`, `pull_request_target` checking out PR code, actions on `@main` or mutable third-party tags, missing timeouts, missing caches and concurrency. Fix high findings first.

Too slow: `gh run view <id> --json jobs > run.json` (GitLab: the pipeline's jobs from the API), three runs or more, then `node scripts/ci-timing.mjs run*.json` shows which job decides the wait and what setup costs. What to do about it, and about jobs that fail at random: [reference/slow-and-flaky.md](reference/slow-and-flaky.md).

## 3. Build the pipeline

Templates per stack: [reference/github-actions.md](reference/github-actions.md) and [reference/gitlab-ci.md](reference/gitlab-ci.md).

- Triggers: `pull_request` and `push` to the main branches; `workflow_dispatch` for manual runs. Never `pull_request_target` for building PR code.
- `permissions: contents: read` at the top; widen per job only when needed (e.g. `packages: write` for publishing).
- `concurrency` with `cancel-in-progress: true` for PRs; `timeout-minutes` on every job.
- Jobs: lint and types (fast, fail early), tests (with `services:` for Postgres, MySQL or Redis when the tests need them), build. Run in parallel where independent.
- Caching through the setup actions (`cache: npm|pnpm|pip|poetry|gradle|maven`) or `actions/cache` keyed on the lockfile; Docker builds with Buildx and `cache-from/to: type=gha`.
- Matrix only for what the project supports; one version for apps.
- Pin versions: language versions from the project files; first-party actions to a major tag, third-party to a commit SHA.
- Secrets: only through `secrets.*` mapped to `env:`, never echoed, never available to fork PRs; prefer OIDC over long-lived cloud keys.

## 4. Verify

- `actionlint` or `glab ci lint` if available; run the same commands locally first so CI failures are real.
- Commit on a branch and let the user push; read the run with `gh run view --log-failed` (condense with `tail` or the `test-loop` squeezer) instead of dumping full logs.

## Report

Files created or changed, the jobs and what each runs, the ci-timing line before and after, required secrets or variables (names only) the user must add, and ci-lint findings fixed or left.
