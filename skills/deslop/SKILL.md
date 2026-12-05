---
name: deslop
description: Cleans the lines a coding agent added in the current diff of the usual machine-written leftovers - comments that repeat the code, defensive checks for things that cannot happen, needless type escapes, try/catch that swallows errors, wordy log messages, unused helpers, a style different from the rest of the file, and inflated prose in docs. Fixes them in place, only in added lines, and lists what it changed. Run only on request. Use for "/deslop", "$deslop", "clean up the AI code", "make this look like our code".
license: MIT
compatibility: Requires git.
metadata:
  title: Clean machine leftovers from a diff
  category: quality
  tags: cleanup, style, diff
  version: 0.4.0
---

# Deslop

Project first: read `.skribly/project.json` and `.skribly/lessons.md` when they exist; their commands, conventions and lessons win over guesses. No profile: suggest the `project` skill once.

Scope: only lines added in the diff (`git diff <base> -U0`). Never rewrite code that was there before.

## Remove or fix

- Comments that say what the next line does; keep a comment only if it says why, and follow the project's comment rule (some projects allow a header block only).
- Guards for impossible states (a null check on a value the type already makes non-null), and `catch` blocks that hide an error instead of handling it.
- Type escapes (`any`, `as unknown as`, `@ts-ignore`, `# type: ignore`) where a real type is easy.
- Helpers used once that only rename a call; dead parameters; leftover debug output.
- Names, quotes, import order and error style that differ from the file around them.
- In docs and messages: filler ("robust", "seamless", "leverage"), repeated summaries, headings for two lines of text. The `writing` skill holds the style.

## Then

Run the related checks (`test-loop`). List the changes as `file:line - what`, and anything you were unsure about separately; do not commit.
