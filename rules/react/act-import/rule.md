---
id: react/act-import
title: "Tests import `act` from `react`, not `react-dom/test-utils`."
severity: low
versions: "19+"
applies: "*.test.*, *.spec.*"
check: 'from\s+["'']react-dom/test-utils["'']'
skill: framework-guide
source: "React 19 upgrade guide"
url: https://react.dev/blog/2024/04/25/react-19-upgrade-guide
since: 0.3.0
---

## Why

`act` moved to `react` and the `react-dom/test-utils` export is deprecated in 19.

## Fix

Change the import; the call stays the same.

## Examples

```ts
// bad
import { act } from 'react-dom/test-utils'
// good
import { act } from 'react'
```
