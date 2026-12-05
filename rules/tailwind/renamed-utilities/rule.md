---
id: tailwind/renamed-utilities
title: "Tailwind 4 markup uses the renamed shadow, radius, blur and outline utilities."
severity: medium
versions: "4+"
applies: "*.css, tailwind.config.*, postcss.config.*, vite.config.*, *.html, *.jsx, *.tsx, *.vue, *.svelte"
review-only: "`shadow-sm` and `rounded-sm` are valid in Tailwind 4 with a new size, so a line cannot tell old from new."
skill: framework-guide
source: "Tailwind CSS, upgrade guide"
url: https://tailwindcss.com/docs/upgrade-guide
since: 0.3.0
---

## Why

The scales moved one step in v4, so an old class now gives a different size: `shadow-sm` is `shadow-xs`, `shadow` is `shadow-sm`, `rounded-sm` is `rounded-xs`, `rounded` is `rounded-sm`, `blur-sm` is `blur-xs`, `outline-none` is `outline-hidden`.

## Fix

Rename the classes, or run the official upgrade tool, and check the screens.

## Examples

```html
<!-- bad -->
<div class="shadow rounded outline-none">
<!-- good -->
<div class="shadow-sm rounded-sm outline-hidden">
```
