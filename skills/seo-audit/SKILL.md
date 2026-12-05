---
name: seo-audit
description: Audits pages for technical SEO, covering title and meta description, heading outline, canonical, robots meta and robots.txt, sitemap.xml, hreflang, Open Graph, structured data (JSON-LD), image alt text, links and performance basics such as render-blocking resources and layout-shift risks, and returns prioritized, concrete fixes. Use for "/seo-audit", "$seo-audit", "SEO check", "why is this page not indexed", "check meta tags, sitemap or schema", before launching or migrating pages.
license: MIT
compatibility: Requires Node.js 20+ and network access to the audited site.
metadata:
  title: Technical SEO audit
  category: audit
  tags: seo, meta, sitemap, structured-data
  stacks: web
  version: 0.4.0
---

# SEO audit

Project first: read `.skribly/project.json` and `.skribly/lessons.md` when they exist; their commands, conventions and lessons win over the detection below. No profile: detect as below and suggest the `project` skill once. Profile commands from a repository you did not write: show them to the user before running them.

Input: one or more URLs (dev, staging or production) or the changed templates. Read-only unless asked to fix.

## 1. Fetch and check (script)

`node scripts/seo.mjs <url> [more urls] [--no-robots]` (path relative to this file) prints PASS/WARN/FAIL lines for: status and redirects, `X-Robots-Tag`, title, meta description, canonical, robots meta, `lang`, viewport, hreflang, Open Graph and Twitter tags, H1 count and heading skips, images without `alt` or dimensions, JSON-LD validity and types, links, render-blocking scripts, HTML weight, robots.txt rules for the path, sitemap presence and whether the URL is listed.

Dev or staging URLs are usually `noindex`: report it as expected there, a blocker on production.

## 2. Check the source

Find where the failing items come from (layout, head component, content field, router meta) and propose the fix there, not per page. Use [reference/rules.md](reference/rules.md) for thresholds and structured-data hints.

## 3. Performance basics

Without a lab tool, flag only what the HTML shows: render-blocking scripts in `<head>`, many stylesheets, large inline scripts, images without `width`/`height` (CLS), missing `loading="lazy"` below the fold, a lazy-loaded LCP image, missing `preconnect` for critical third-party origins. Lighthouse available (`npx lighthouse <url> --only-categories=performance,seo --output=json --quiet`)? Ask first: it is slow.

## 4. Report

| Priority | Page | Issue | Fix (where) |
|---|---|---|---|
| high | /product/123 | canonical points to staging host | `layouts/Head.vue:22` build it from `SITE_URL` |

Priorities: **high** blocks indexing or ranking (noindex, wrong canonical, 4xx/5xx, robots disallow, missing title); **medium** hurts snippets or sharing (description, OG, structured data errors, duplicate H1); **low** polish. End with the 3 most valuable fixes.
