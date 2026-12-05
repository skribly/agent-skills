---
id: react/use-action-state
title: "Form action state uses `useActionState` from `react`, not `useFormState` from `react-dom`."
severity: high
versions: "19+"
applies: "*.jsx, *.tsx"
check: '\buseFormState\b'
skill: framework-guide
source: "React 19"
url: https://react.dev/blog/2024/12/05/react-19
since: 0.3.0
---

## Why

`ReactDOM.useFormState` is deprecated and renamed `React.useActionState` in 19.

## Fix

Import `useActionState` from `react`; the arguments stay the action and the initial state.

## Examples

```tsx
// bad
import { useFormState } from 'react-dom'
// good
import { useActionState } from 'react'
```
