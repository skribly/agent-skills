---
id: tailwind/css-import
title: "A Tailwind 4 stylesheet starts with `@import \"tailwindcss\";`."
severity: high
versions: "4+"
applies: "*.css"
check: '^\s*@tailwind\s+(base|components|utilities)\b'
skill: framework-guide
source: "Tailwind CSS, upgrade guide"
url: https://tailwindcss.com/docs/upgrade-guide
since: 0.3.0
---

## Why

The three `@tailwind` directives are replaced by one import in v4.

## Fix

Replace the directives with the import.

## Examples

```css
/* bad */
@tailwind base;
@tailwind components;
@tailwind utilities;
/* good */
@import "tailwindcss";
```
