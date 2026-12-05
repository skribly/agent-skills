---
id: astro/close-tags
title: "Astro 7 templates close every non-void element and nest elements as HTML allows."
severity: medium
versions: "7+"
applies: "*.astro"
review-only: "An unclosed tag spans lines; the build with the Rust compiler finds it, a line pattern cannot."
skill: framework-guide
source: "Astro, upgrade to v7"
url: https://docs.astro.build/en/guides/upgrade-to/v7/
since: 0.4.0
---

## Why

The Rust compiler, the only one in 7, fails on an unclosed tag and no longer repairs invalid nesting such as a `<div>` inside a `<p>`, so markup the old compiler accepted breaks the build or renders differently.

## Fix

Run the build after the upgrade, add each missing closing tag, and replace invalid nesting with a valid container.

## Examples

```astro
<!-- bad -->
<p>Opening hours
<p><div>Mon to Fri</div></p>
<!-- good -->
<p>Opening hours</p>
<div><div>Mon to Fri</div></div>
```
