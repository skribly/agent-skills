---
id: react/ref-prop
title: "A new React 19 function component takes `ref` as a prop instead of using `forwardRef`."
severity: medium
versions: "19+"
applies: "*.jsx, *.tsx"
review-only: "`forwardRef` still works in React 19; only new code is asked to use the new one, which a line cannot tell apart."
skill: framework-guide
source: "React 19 upgrade guide"
url: https://react.dev/blog/2024/04/25/react-19-upgrade-guide
since: 0.3.0
---

## Why

From 19 a function component receives `ref` like any other prop, and `forwardRef` will be deprecated.

## Fix

Destructure `ref` from the props in new components; leave existing `forwardRef` code until you touch it.

## Examples

```tsx
// bad
const Input = forwardRef((props, ref) => <input ref={ref} {...props} />)
// good
function Input({ ref, ...props }) {
  return <input ref={ref} {...props} />
}
```
