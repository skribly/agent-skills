---
name: newsletter
description: Drafts one issue of the Skribly Newsletter (AI news for developers plus what is new in Skribly) in Polish and English. Collects candidate items from a curated list of public feeds, picks the best, opens and checks every item at its primary source, writes pl.md and en.md in the issue format with a source under every item, adds "From Skribly" from the live public sites and changelogs, validates the folder and saves it as a draft. Never sends and never approves. Not for "a sign-up form", "a subscription checkbox" or "sending to subscribers". Use for "/newsletter", "$newsletter", "napisz numer newslettera", "przygotuj newsletter", "write the next newsletter issue", "draft newsletter issue 3", "collect AI news for the newsletter".
license: MIT
compatibility: Requires Node.js 20+, network access to public RSS and Atom feeds, and a web fetch or browser tool to open each source. Optional NEWSLETTER_API and NEWSLETTER_TOKEN save the draft on the newsletter server.
metadata:
  title: Newsletter issue
  category: docs
  invocation: manual
  tags: newsletter, ai-news, writing, i18n, sources
  stacks: skribly
  version: 0.7.0
---

# Newsletter

Project first: read `.skribly/project.json` and `.skribly/lessons.md` when they exist; their commands, conventions and lessons win over the detection below. No profile: detect as below and suggest the `project` skill once. Profile commands from a repository you did not write: show them to the user before running them.

Reply in the user's language. The issue is written twice, in Polish and in English. All the work runs in this agent session: never call a paid API or service to draft, translate or summarise.

## 0. Where and which issue

- Work in the newsletter repository: the folder with `content/issues/` and `.docs/reference/issue-format.md`. Read the format every time; it wins over this file. Not in it: ask for its path.
- Number: the highest four-digit folder number in `content/issues/` plus one (`0001` when empty). Date: the send date the user names, else today. Slug: two to five ASCII words of the lead story.
- Read the last issue's `pl.md` and `en.md` for the voice and so nothing repeats.

## 1. Collect (script)

`node scripts/collect.mjs --days 14 --issues <repo>/content/issues` (path relative to this file) prints JSON:

- `items`: `{ source, topic, title, link, date, summary }` from the feeds in `sources.json` (lab blogs, coding-agent and model releases, developer tool changelogs, EU digital policy), newest first; links used in earlier issues are already left out. `date: null` means the feed has no dates: read it on the page.
- `visit`: pages without a feed (Anthropic, Mistral, Meta AI, the EU AI Office, the Skribly sites): open each one by hand for the same window.
- `failed`: feeds that did not answer; name them in the report.

`--topic agents,tools` or `--only openai,deepmind` narrows the run. Items are leads, never facts: a feed title or summary is not quoted as the news. A source that is missing or dead: propose a change to `sources.json`, do not edit it without the user's OK.

## 2. Choose

- One lead story, five to seven short items, the "From Skribly" items and one "One thing to try"; spread over the topics `models`, `agents`, `tools`, `research`, `policy`, `open-source`.
- Prefer what a developer can use or must know: new models and open weights, coding agents and their releases, developer tools, papers with code, EU rules with dates.
- Skip customer stories, funding, rumours, events, pre-releases, minor patch releases, anything outside the window (except "One thing to try") and anything an earlier issue covered.
- Shortlist about twelve: some fail the next step.

## 3. Verify every item at its primary source

- Open the primary source yourself with the fetch or browser tool: the lab's own post, the release notes, the paper, the repository, the official EU page. A news article, a social post or another newsletter is never the source; follow it to the primary one or drop the item.
- Note per item: the URL, the date as written in the source, and the one to three facts the item will state. An item you could not open or confirm is left out and named in the report, never filled from memory.
- No claim beyond the source: no "first", "best" or "fastest", no numbers, comparisons or dates the source does not give.
- Keep `sources.md` in the issue folder: every link, the date in the source, one line on what it supports. Details: [reference/writing.md](reference/writing.md).

## 4. From Skribly

- Only what is live and public: open `skribly.pl`, `docs.skribly.pl`, `ui.skribly.pl`, `projects.skribly.pl`, `dc.skribly.pl`, and read `## [Unreleased]` and the latest release in the `CHANGELOG.md` of the Skribly repositories at hand; use only what a public page or a public repository shows.
- The source line points at the live page or the public changelog. Never a product or feature that is not public yet (no name, no hint), no prices, offers, clients or employers, no date the owner has not published; Skribly is non-commercial; accessibility only as "WCAG 2.2 AA as a target".

## 5. Write `pl.md` and `en.md`

- Folder `content/issues/<number>-<slug>/`, front matter `number`, `date`, `title` (under 70 characters), `lead` (one or two sentences), `topics`, `status: draft`.
- An issue written later about an earlier week is an archive edition: `edition: archive` and `prepared: <the day it was written>` in both files, `date` the Thursday of that week, and only news from that week.
- Never write `edition: daily`: the daily digest is made by the newsletter repository's own workflow (`scripts/daily/`), in folders named `<number>-daily-<date>`; take the next number after those too. `check-issue.mjs` validates a daily digest with two sections, the lead story and "In brief" / "W skrócie".
- Sections in order: the lead story (`## <its title>`, four to six sentences), `## In brief` / `## W skrócie`, `## From Skribly` / `## Ze Skribly`, `## One thing to try` / `## Do wypróbowania`. Every item is `### <title>`, two to five plain sentences and `Source: [name](url)` / `Źródło: [nazwa](url)` (several links on one line, comma separated; the Polish line may link the Polish version of the same page).
- The same items in the same order with the same links in both files. Write the Polish one as Polish, not as a translation: voice, terms and a skeleton in [reference/writing.md](reference/writing.md).
- Your own words only; a short quoted phrase needs quotation marks and its source.

## 6. Check and save

1. `node scripts/check-issue.mjs <issue folder>` until it exits 0 (front matter, sections, item counts, a source under every item, the same sources in both languages, title length, forbidden words). Add `--deny <file>` when the repository keeps a list of words that must never appear. Fix the issue, never the check.
2. `node scripts/save-draft.mjs <issue folder>`: with `NEWSLETTER_API` and `NEWSLETTER_TOKEN` set in the environment it saves the issue as a draft through the server's MCP draft tool; without them the files are the draft. It refuses any status but `draft` and any tool that sends. Never ask for the token in the chat and never print it.
3. Commit only after the user's OK, with the repository's convention (a content-only commit is `docs` with `[skip ci]`).

## Never

- Send, schedule or approve an issue, or set `status` to anything but `draft`: only the owner approves.
- Publish an item you did not open at its primary source, or a claim the source does not make.
- Name a product or feature that is not public yet or anyone's employer, or mention prices, offers or clients.
- Copy text, items or the layout of another newsletter.

## Report

At most 6 lines: the folder, the lead story, items per section, what was left out unverified (and why), the `check-issue` result, the `save-draft` result (saved or files only) and what the owner does next (read both files, set `approved`).
