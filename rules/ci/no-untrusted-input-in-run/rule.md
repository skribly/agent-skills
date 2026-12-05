---
id: ci/no-untrusted-input-in-run
title: "A `run:` step never puts `${{ github.event.* }}` text such as a title or branch name inline in the script."
severity: critical
applies: ".github/workflows/*.yml, .github/workflows/*.yaml"
check: '\brun:.*\$\{\{\s*github\.(event\.|head_ref\b)'
skill: ci-setup
source: "GitHub Docs, script injections"
url: https://docs.github.com/en/actions/concepts/security/script-injections
since: 0.3.0
---

## Why

The expression is pasted into the shell script before it runs, so a pull request title with a quote and `$(...)` in it runs as code with the job's token.

## Fix

Pass the value through `env:` and use the shell variable, quoted, in the script.

## Examples

```yaml
# bad
- run: echo "Title: ${{ github.event.pull_request.title }}"
# good
- env:
    TITLE: ${{ github.event.pull_request.title }}
  run: echo "Title: $TITLE"
```
