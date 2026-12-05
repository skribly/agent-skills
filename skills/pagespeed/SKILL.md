---
name: pagespeed
description: Measures and improves Core Web Vitals (LCP, CLS, INP, TBT) with PageSpeed Insights for public URLs or local Lighthouse for localhost, condenses the report to the top opportunities for mobile and desktop, and runs a fix-measure loop with framework-specific fixes for Next.js, Vite, Django and Laravel. Use for "/pagespeed", "$pagespeed", "Lighthouse score", "Core Web Vitals", "why is the page slow", "improve LCP/CLS/INP", performance budgets before a release.
license: MIT
compatibility: Requires Node.js 20+ and network access to the PageSpeed Insights API; local URLs need npx and Chrome for Lighthouse.
metadata:
  title: PageSpeed and Web Vitals
  category: audit
  tags: performance, lighthouse, core-web-vitals, frontend
  stacks: web
  version: 0.4.0
---

# PageSpeed

Project first: read `.skribly/project.json` and `.skribly/lessons.md` when they exist; their commands, conventions and lessons win over the detection below. No profile: detect as below and suggest the `project` skill once. Profile commands from a repository you did not write: show them to the user before running them.

Never paste raw Lighthouse JSON into the chat (it is around 0.5-1 MB). The script condenses it to ~1 KB.

## 1. Measure

- `node scripts/psi.mjs <url>` (path relative to this file) measures mobile and desktop and prints: score, lab metrics, field data (CrUX p75, when Google has it), the LCP element, and the top opportunities with savings and the offending resources.
- Public URL: PageSpeed Insights API. `PSI_API_KEY` in the environment raises the quota (HTTP 429 means quota; ask the user for a key).
- localhost or a private URL (or `--local`): local Lighthouse through `npx lighthouse`. It needs Chrome and downloads Lighthouse on first use, so ask first. Dev servers are slow and unminified: measure a production build (`build` + `preview`/`start`) whenever possible and say which one you measured.
- An existing report: `--file report.json`. One strategy only: `--strategy mobile`.
- Lab runs vary by about 10%. Compare the median of 3 runs before claiming a win or a regression.

## 2. Prioritise

Mobile first. Fix what moves the failing metric:

| Metric (good) | Usual causes |
|---|---|
| LCP (2.5 s) | slow TTFB, render-blocking CSS/JS, LCP image lazy-loaded or not preloaded, huge images, web fonts |
| CLS (0.1) | images/iframes/ads without size, late-injected banners, font swaps, animations of layout properties |
| INP (200 ms) / TBT | long tasks, heavy hydration, big bundles, third-party scripts, expensive event handlers |

## 3. Fix loop (max 3 rounds)

1. Pick the 1-3 biggest opportunities. Look up the fix for the stack in [reference/fixes.md](reference/fixes.md) (Next.js, Vite, Django, Laravel and generic fixes).
2. Make the smallest change, rebuild and re-measure the same URL and strategy.
3. Report before and after: `mobile 54 -> 78 · LCP 4.1 s -> 2.3 s · CLS 0.21 -> 0.02`.
4. No gain after a change: revert it and explain why instead of stacking guesses.

Never remove features, lower image quality noticeably, or change caching on production infrastructure without approval. INP can only be confirmed with field data or a manual interaction trace; say so.

## Report

Score and metrics per strategy, the fixes applied (file:line), the measured effect, and the remaining top items with an effort estimate (S/M/L).
