---
id: tailwind/theme-in-css
title: "The Tailwind 4 theme is defined in CSS with `@theme`; a JavaScript config is loaded only with `@config`."
severity: high
versions: "4+"
applies: "*.css, tailwind.config.*"
review-only: "A JavaScript config is allowed when CSS loads it with `@config`, which is in another file."
skill: framework-guide
source: "Tailwind CSS, upgrade guide"
url: https://tailwindcss.com/docs/upgrade-guide
since: 0.3.0
---

## Why

v4 no longer reads `tailwind.config.js` on its own, so its theme silently stops applying.

## Fix

Move tokens to `@theme { --color-brand: ...; }`, or load the old file with `@config "./tailwind.config.js";`.

## Examples

```css
/* bad */
/* theme only in tailwind.config.js */
/* good */
@theme {
  --color-brand: oklch(0.6 0.2 250);
}
```
