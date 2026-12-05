---
id: astro/inline-whitespace
title: "Astro 7 templates write an explicit `{\" \"}` where a space between inline elements must survive."
severity: low
versions: "7+"
applies: "*.astro"
review-only: "A missing space shows only in the rendered page; the source lines look the same."
skill: framework-guide
source: "Astro, upgrade to v7"
url: https://docs.astro.build/en/guides/upgrade-to/v7/
since: 0.4.0
---

## Why

`compressHTML` now defaults to `'jsx'`, which drops the whitespace between elements the way JSX does, so two inline elements on separate lines render with no space between them.

## Fix

Put `{" "}` between inline elements that need a space, or set `compressHTML: true` in `astro.config.*` to keep the HTML-aware behaviour of 6.

## Examples

```astro
<!-- bad: renders "helloworld" -->
<span>hello</span>
<em>world</em>
<!-- good -->
<span>hello</span>{" "}<em>world</em>
```
