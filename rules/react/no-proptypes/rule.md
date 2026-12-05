---
id: react/no-proptypes
title: "Function components do not rely on `propTypes` or `defaultProps`."
severity: medium
versions: "19+"
applies: "*.jsx, *.tsx"
check: '\.(propTypes|defaultProps)\s*='
skill: framework-guide
source: "React 19 upgrade guide"
url: https://react.dev/blog/2024/04/25/react-19-upgrade-guide
since: 0.3.0
---

## Why

React 19 removes `propTypes` checks and `defaultProps` for function components, so both are silently ignored.

## Fix

Type props with TypeScript and give defaults as default parameters.

## Examples

```tsx
// bad
Button.defaultProps = { size: 'md' }
// good
function Button({ size = 'md' }) {}
```
