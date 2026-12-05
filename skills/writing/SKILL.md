---
name: writing
description: Gives every text an agent writes for people (commit bodies, pull request descriptions, tracker comments, reports, docs, interface strings, release notes) one plain style in Polish or English - short sentences, the concrete fact before the explanation, the reader's words instead of jargon, no filler, no hype and no machine-sounding phrases. Rewrites a given text on request. Use for "/writing", "$writing", "make this sound human", "rewrite this plainly", "popraw ten tekst", and as the style the docs and report skills follow.
license: MIT
compatibility: Requires Node.js 20+ for the check script and git for its diff mode.
metadata:
  title: Plain writing for people
  category: docs
  tags: writing, style, polish, english
  loads: reference/avoid-en.md
  version: 0.4.0
---

# Writing

Read `.skribly/project.json` for the project's languages and any style guide it names (a glossary, a tone file); those win.

## Rules for both languages

- Lead with what the reader needs: the result, the decision, the action. Context comes after.
- One idea per sentence; sentences under 25 words; paragraphs of one to three sentences.
- Concrete over general: "the export takes 4 s for 10,000 rows", not "the export is fast".
- No filler or hype: drop "simply", "seamless", "robust", "leverage", "powerful", "in order to", exclamation marks.
- Say what is not done or not sure, plainly. Never claim a check you did not run.
- Keep the terms the project already uses (its glossary, its interface labels).

## Polish

Natural Polish, not translated English: no calques ("adresować problem", "w momencie kiedy"), the right register for the reader (Ty in product texts, neutral in docs), Polish quotation marks „…" in prose, a non-breaking space after one-letter words in typeset text when the project does that.

## English

Plain British or American spelling as the project uses, active voice, contractions only in informal texts.

## Check by script

The words and constructions to avoid are data: [reference/avoid-en.md](reference/avoid-en.md) and [reference/avoid-pl.md](reference/avoid-pl.md), each with the positive rules and one before/after example.

- A text: `node scripts/check.mjs <file>` (or `-` for standard input, such as a commit body or a PR description).
- A change: `node scripts/check.mjs --diff [--base <ref>]` checks only the added lines of Markdown and text files (`--all` for every file); a saved diff file works as `<file>`.
- `--lang en|pl` narrows the list. Each hit is `file:line "found" -> hint`; exit 1 when something is found. A hit is a prompt to rewrite, not a rule to obey blindly: a quoted term or a product name stays.

## Rewriting a given text

Return the rewritten text first, then at most three lines on what you changed and why.
