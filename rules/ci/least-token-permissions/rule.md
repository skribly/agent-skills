---
id: ci/least-token-permissions
title: "Every workflow sets `permissions:` to the least the jobs need."
severity: high
applies: ".github/workflows/*.yml, .github/workflows/*.yaml"
review-only: "The bad case is a missing `permissions:` key, which no single line shows."
skill: ci-setup
source: "GitHub Docs, permissions for the GITHUB_TOKEN"
url: https://docs.github.com/en/actions/security-for-github-actions/security-guides/automatic-token-authentication#modifying-the-permissions-for-the-github_token
since: 0.3.0
---

## Why

Without the key the token gets the repository default, which may be write access to code, packages and pull requests for a job that only runs tests.

## Fix

Put `permissions: contents: read` at the top of the workflow and grant more (such as `pull-requests: write`) only on the job that needs it.

## Examples

```yaml
# bad: no permissions key
on: pull_request
jobs:
  test: ...
# good
on: pull_request
permissions:
  contents: read
jobs:
  test: ...
```
