---
id: tailwind/postcss-plugin
title: "Tailwind 4 runs through `@tailwindcss/postcss` or `@tailwindcss/vite`, not the `tailwindcss` PostCSS plugin."
severity: medium
versions: "4+"
applies: "postcss.config.*, vite.config.*"
check: '["'']?\btailwindcss["'']?\s*:\s*\{|\brequire\(\s*["'']tailwindcss["'']\s*\)'
skill: framework-guide
source: "Tailwind CSS, upgrade guide"
url: https://tailwindcss.com/docs/upgrade-guide
since: 0.3.0
---

## Why

In v4 the PostCSS plugin lives in its own package, so `tailwindcss` in the plugin list fails.

## Fix

Use `@tailwindcss/postcss` in PostCSS, or the `@tailwindcss/vite` plugin in Vite.

## Examples

```js
// bad
plugins: { tailwindcss: {} }
// good
plugins: { '@tailwindcss/postcss': {} }
```
