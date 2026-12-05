# Writing a newsletter issue

Read with `SKILL.md`. The binding format is `.docs/reference/issue-format.md` of the newsletter repository; when it
and this file differ, the format wins.

## Readers and voice

- Developers and curious people who build with AI, in Poland and beyond. They have five minutes.
- Plain words, short sentences, active voice. Say what happened, who did it, what it changes for a developer, and
  where to read more. No hype words ("revolutionary", "game-changer", "przełomowy", "rewolucja"), no exclamation
  marks, no emojis, no "we" for the industry.
- An item says only what its source says. Dates as written in the source ("on 10 November" / "10 listopada"). Version
  numbers and names exactly as the source writes them.
- Uncertain or preliminary in the source (a preview, a proposal, a draft act): say so in the item.

## Polish, not a translation

Write `pl.md` from your notes, not from `en.md`. The two may differ in sentence order and wording; they must not
differ in facts, items, order or links.

- Natural word order and Polish idiom: "Google udostępnił", "w wersji 2.1 doszło", "można już", not calques such as
  "Google ogłosił dostępność" or "jest teraz dostępne do użycia".
- Keep a product, model or command name as it is (`Claude Code`, `Gemini CLI`, `ollama run`); decline it only when
  Polish needs it and it reads naturally ("w Ollamie" is fine, "w Claudzie Code" is not: write "w Claude Code").
- Common terms: open weights: otwarte wagi; release: wydanie; release notes: informacje o wydaniu; coding agent: agent
  do programowania; benchmark: benchmark; context window: okno kontekstu; fine-tuning: dostrajanie; changelog:
  lista zmian; preview: wersja zapoznawcza; general-purpose AI model: model AI ogólnego przeznaczenia (the AI Act
  term).
- Polish dates: "12 listopada 2026"; Polish numbers: "1,5 mln", "2,3 tys."; quotation marks „…”.
- Titles: sentence case in both languages, under 70 characters, no clickbait, no colon chains.

## Verifying a source

| Kind                    | Primary source                                         | The date to use                         |
| ----------------------- | ------------------------------------------------------ | --------------------------------------- |
| A lab's announcement    | The post on the lab's own site                         | The date printed on the post            |
| A release of a tool     | The release page or the release notes in the repo      | The release date on that page           |
| A model with open weights | The model card or the lab's post, and the repository | The post or the first upload date shown |
| A paper                 | The arXiv abstract page or the publisher's page        | The submission date of the version cited |
| EU policy               | The official page on `europa.eu` or the Official Journal | The publication date on the page      |
| Skribly                 | The live public page or the public `CHANGELOG.md`      | The date in the changelog, if any       |

- Open the page and read the part the item relies on. A feed summary, a search snippet or a page you could not load
  does not count; leave the item out.
- A release feed entry: open the release page and read its notes; one release with real changes beats three patch
  tags.
- Paywalled or login-only pages are not sources.

## `sources.md`

Next to `pl.md` and `en.md`, for the owner's review; not sent.

```markdown
# Sources of issue 3

| Item                     | Link                          | Date in source | Supports                                  |
| ------------------------ | ----------------------------- | -------------- | ----------------------------------------- |
| Lead: <title>            | https://example.org/post      | 10 Nov 2026    | the release, the two new features named   |
```

## "One thing to try"

A free tool, command or technique a developer can try in about ten minutes, with the link to its install or docs
page. It may be older than the window. Nothing paid, nothing that needs a sales call, no affiliate links.

## Skeleton

```markdown
---
number: 3
date: 2026-11-26
title: "Agents learn to read the docs"
lead: "One or two sentences that sum up the issue."
topics: [agents, tools, skribly]
status: draft
---

## <The lead story's title>

Four to six sentences.

Source: [Name](https://example.org/post)

## In brief

### <Item title>

Two to five sentences.

Source: [Name](https://example.org/release)

## From Skribly

### <Item title>

Two to five sentences.

Source: [skribly.pl](https://skribly.pl)

## One thing to try

### <Tool or technique>

Two to five sentences: what it is and the first command.

Source: [Name](https://example.org/docs)
```

`pl.md` has the same shape with `## W skrócie`, `## Ze Skribly`, `## Do wypróbowania` and `Źródło: [nazwa](url)`.
