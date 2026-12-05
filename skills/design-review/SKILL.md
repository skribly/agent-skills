---
name: design-review
description: Reviews a site page or component against the plan's fails-review list (design.md section 10.5) and the cross-site checklist (section 12), both read live. A script scans the files for emoji icons, purple and blue gradients, glass effects, stock illustrations, missing alt, landmarks and the single h1, title, meta and hreflang rules, third-party scripts and wording bans; the rest is judged by eye on screenshots at 360 and 1440 px in each theme. Read-only. Use for "/design-review", "$design-review", "review this page's design", "does this page fail review", "run the cross-site checklist on this page".
license: MIT
compatibility: Requires Node.js 20+.
metadata:
  title: Design review of a page
  category: quality
  tags: design, review, checklist, accessibility, seo
  stacks: web
  version: 0.4.0
---

# Design review

Project first: read `.skribly/project.json` and `.skribly/lessons.md` when they exist; their commands, conventions and lessons win over the detection below. No profile: detect as below and suggest the `project` skill once. Profile commands from a repository you did not write: show them to the user before running them.

Reply in the user's language; findings are written in English. It reviews, it does not redesign: fixes are separate small commits.

## 0. Read the live rules, never a copy

1. Plan folder: `.docs/plan` of the repository, or `skriblyCore/.docs/plan` beside it. Pass `--plan <dir>` to the script when it is elsewhere.
2. `node scripts/design-review.mjs rules` (path relative to this file) prints the "Fails review" list of `design.md` 10.5 and the rows of the checklist in section 12 as they stand today. The plan wins over this file. Read 10.4 to 10.6 of `design.md` for the visual direction when judging a page.
3. If an MCP server of the project is connected (browser automation such as Chrome DevTools or Playwright, Figma, docs), prefer it for screenshots, console and network, and for the Figma frame the page was built from; the files stay the source of truth.

## 1. Scan

`node scripts/design-review.mjs scan <built dist, source folder or file>` (add `--page` for a full page) prints `FAIL` or `WARN` with `file:line` and the rule it breaks, then the manual list. It exits 1 on any FAIL. Words the project must never show (an old name, an internal service) go in `.skribly/wording.json` as `{"terms": [...]}` or a file passed with `--terms`; a hit names the term's position, never the term. Run it on the built output (`dist`) for the page rules and on the source for the style rules. It checks only what a script can see: never claim a page passes the review because the scan is clean.

## 2. Look at the page

For what the scan cannot judge, open the page on a phone (360 px) and a desktop (1440 px), in light, dark, high contrast and system, and in both languages where there are two. Walk the manual list the scan prints (the "Fails review" items of 10.5). Check the writing: concrete, specific, Polish written as Polish.

For the rows marked Playwright, axe or Lighthouse in section 12 run the repository's own test, or the `browser-check`, `wcag-audit` and `pagespeed` skills, and quote their output. Do not tick a row you did not run.

## 3. Report findings first

One line each, ordered by severity: the rule (the 10.5 item or the checklist row, as the scan names it), `file:line` or the viewport, and the concrete fix. Then the rows that passed and the rows not run, with the reason. The design plugin (`design-critique`, `ux-copy`, `accessibility-review`) can add depth where installed; this skill's report stays the one the owner reads.

## Report

At most 8 lines: scan result (fail and warn counts), manual findings, rows not run, and the next fix.
