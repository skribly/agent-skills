---
id: tailwind/border-ring-defaults
title: "Tailwind 4 markup sets the border colour and the ring width it means."
severity: low
versions: "4+"
applies: "*.css, tailwind.config.*, postcss.config.*, vite.config.*, *.html, *.jsx, *.tsx, *.vue, *.svelte"
review-only: "Whether markup relies on the old default colour or width is a reading of the design."
skill: framework-guide
source: "Tailwind CSS, upgrade guide"
url: https://tailwindcss.com/docs/upgrade-guide
since: 0.3.0
---

## Why

In v4 `border` uses `currentColor` and `ring` is 1px by default, so old markup changes colour and width.

## Fix

Add the colour (`border-gray-200`) and width (`ring-3`) explicitly.

## Examples

```html
<!-- bad -->
<div class="border ring">
<!-- good -->
<div class="border border-gray-200 ring-3 ring-blue-500">
```
