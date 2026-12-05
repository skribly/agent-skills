---
id: docs/changelog-for-people
title: "The changelog lists notable changes per version for people, not a dump of commit messages."
severity: low
applies: "CHANGELOG.md"
review-only: "Whether an entry speaks to people or repeats a commit message is a judgement."
skill: release-notes
source: "Keep a Changelog 1.1.0"
url: https://keepachangelog.com/en/1.1.0/
since: 0.3.0
---

## Why

A git log is full of merge commits and internal steps; readers need to know what was added, changed, deprecated, removed, fixed or secured, and when.

## Fix

Keep an `Unreleased` section, group entries under Added, Changed, Deprecated, Removed, Fixed and Security, and date each released version.

## Examples

```md
<!-- bad -->
- Merge branch 'fix/x'
- wip
<!-- good -->
## [1.4.0] - 2026-11-19
### Fixed
- Export no longer drops the last row.
```
