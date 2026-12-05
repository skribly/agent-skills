---
id: react/removed-legacy
title: "Code uses `useRef` or callback refs and `createContext`, never string refs or `contextTypes`."
severity: high
versions: "19+"
applies: "*.jsx, *.tsx"
check: '\bref=["'']\w+["'']|\bcontextTypes\s*='
skill: framework-guide
source: "React 19 upgrade guide"
url: https://react.dev/blog/2024/04/25/react-19-upgrade-guide
since: 0.3.0
---

## Why

String refs and the legacy context API are removed in 19.

## Fix

Replace string refs with `useRef` or a callback ref and legacy context with `createContext`.

## Examples

```tsx
// bad
<input ref="name" />
// good
const name = useRef(null)
<input ref={name} />
```
