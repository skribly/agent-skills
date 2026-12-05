---
id: ci/pin-actions-to-sha
title: "A third-party GitHub Action is pinned to a full commit SHA, not a tag or a branch."
severity: high
applies: ".github/workflows/*.yml, .github/workflows/*.yaml"
check: '\buses:\s*["'']?(?!actions/|github/)[\w.-]+/[\w./-]+@(?![0-9a-f]{40}\b)'
skill: ci-setup
source: "GitHub Docs, security hardening, using third-party actions"
url: https://docs.github.com/en/actions/security-for-github-actions/security-guides/security-hardening-for-github-actions#using-third-party-actions
since: 0.3.0
---

## Why

A tag can be moved to other code at any time; a compromised action then runs with the job's token and secrets.

## Fix

Use `uses: owner/action@<40-char sha> # v4.2.0` and let Dependabot update the SHA and the comment. Actions owned by GitHub may stay on a major tag if the team accepts that.

## Examples

```yaml
# bad
- uses: some-org/deploy-action@v2
# good
- uses: some-org/deploy-action@3f1e0c2a9b8d7e6f5a4b3c2d1e0f9a8b7c6d5e4f # v2.3.1
```
