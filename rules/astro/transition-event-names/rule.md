---
id: astro/transition-event-names
title: "Astro 7 code listens to view transition events by name, not through the removed `astro:transitions` constants and helpers."
severity: medium
versions: "7+"
applies: "*.astro, *.ts, *.js, *.mjs"
check: '\bTRANSITION_(BEFORE|AFTER)_\w+|\bTRANSITION_PAGE_LOAD\b|\bisTransitionBefore\w*Event\b|\bcreateAnimationScope\b'
skill: framework-guide
source: "Astro, upgrade to v7"
url: https://docs.astro.build/en/guides/upgrade-to/v7/
since: 0.4.0
---

## Why

The `TRANSITION_*` constants, `isTransitionBeforePreparationEvent()`, `isTransitionBeforeSwapEvent()` and `createAnimationScope()` were deprecated in 6 and are gone in 7, so imports of them fail.

## Fix

Compare `event.type` with the lifecycle event names such as `'astro:before-preparation'` and `'astro:after-swap'`, and drop `createAnimationScope()`.

## Examples

```ts
// bad
import { TRANSITION_AFTER_SWAP } from 'astro:transitions/client'
document.addEventListener(TRANSITION_AFTER_SWAP, refresh)
// good
document.addEventListener('astro:after-swap', refresh)
```
