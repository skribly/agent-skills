---
id: react/create-root
title: "The app mounts with `createRoot` or `hydrateRoot` from `react-dom/client`."
severity: high
versions: "19+"
applies: "*.jsx, *.tsx"
check: '\bReactDOM\.(render|hydrate)\('
skill: framework-guide
source: "React 19 upgrade guide"
url: https://react.dev/blog/2024/04/25/react-19-upgrade-guide
since: 0.3.0
---

## Why

`ReactDOM.render` and `ReactDOM.hydrate` are removed in 19.

## Fix

Create the root once and call `render` on it.

## Examples

```tsx
// bad
ReactDOM.render(<App />, el)
// good
createRoot(el).render(<App />)
```
