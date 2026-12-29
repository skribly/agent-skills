# Shared WCAG 2.2 rules

One rule set for this skill and for Skribly's browser extension, so an issue a coding agent fixed is checked the same
way for a person in the browser. It covers what `axe-core` cannot judge or does not check, because it depends on layout
geometry and on the keyboard focus. Plain ES modules, no dependency, no request; they run in a page.

| Rule id | WCAG 2.2 | Impact | Fails | Needs a person |
| --- | --- | --- | --- | --- |
| `skribly.target-size-minimum` | 2.5.8 Target Size (Minimum), AA | `serious` | A pointer target (`a[href]`, `button`, `input`, `select`, `textarea`, `summary`, `[role="button"]`, `[tabindex="0"]`) smaller than 24 x 24 CSS px, unless a 24 px circle centred on it meets neither another target's box nor the 24 px circle of another undersized target. A checkbox or radio with a label of 24 x 24 px passes. | An undersized link in a line of text (its block holds words that are not a link), and a checkbox or radio at the browser's own size. |
| `skribly.touch-target-recommended` | 2.5.5 Target Size (Enhanced), AAA | `moderate` | Never: it is advice. | On a screen up to 480 px wide, a control smaller than 44 x 44 CSS px that the rule above did not already fail. |
| `skribly.focus-not-obscured` | 2.4.11 Focus Not Obscured (Minimum), AA | `serious` | A control that is entirely behind fixed or sticky content while it has the focus. | The same behind content that may be see-through, or when something else covers a part. |
| `skribly.focus-order-visual-jump` | 2.4.3 Focus Order, A | `moderate` | A positive `tabindex`, and a jump back up the page of more than 240 px between two tab stops in a row inside the same landmark. A jump to the top of the next column can be the right reading order: look before you change it. | The page takes the focus away from its controls (a focus trap or a script). A group that keeps one tab stop among its own members is not reported. |
| `skribly.focus-appearance-visible` | 2.4.7 Focus Visible, AA | `serious` | Nothing on the control, its label, its near relatives or their `::before` and `::after` changes its look when it gets the keyboard focus. | A text field that shows only its cursor; a focus the browser did not count as keyboard focus; a page that did not have the window focus. |

Not covered: the inside of an `iframe`, closed shadow roots, and whether a visible focus has enough contrast (2.4.13).
A check that finds nothing is not a statement of conformance, and every result carries that sentence (`disclaimer`).

## Files

- `index.mjs`: `run(root, options)`, `collectPage`, `runSkriblyWcagRules`, the rules and `RULE_SET_VERSION`.
- `collect.mjs`: `collectPage`, the only part that touches a page. Its header says what it measures and how the focus
  walk leaves the page as it was (scroll positions and focus are put back; nothing is clicked or typed).
- `target-size.mjs`, `touch-target.mjs`, `focus-order.mjs`, `focus-obscured.mjs`, `focus-visible.mjs`: one rule each, a
  pure function over what `collectPage` read. `finding.mjs` builds a finding, `texts.mjs` holds the English and Polish
  texts.
- `fixtures/`: pages and `expected.json`, the selectors each rule must name on them and at which viewport.

## Using it

```js
import { run } from './rules/index.mjs'

const { version, disclaimer, coverage, findings, needsReview } = await run(document, { lang: 'pl' })
```

`findings` and `needsReview` are lists in the finding shape of `AuditReportV1` (`ruleId`, `impact`, `standardRefs`,
`title`, `helpUrl`, `occurrences` with `selector`, `snippet` and `failureSummary`). `root` is a document, or an element
to report only what lies inside it. Options: `lang` (`en` or `pl`), `selector`, `maxStops` (200 focus steps),
`maxTargets` (2000), `walkFocus: false` (only what can be measured without moving the focus) and
`snippetOf(element)`. `coverage` says how many targets and tab stops there were and how many the walk reached.

From outside the page (Playwright, as `scripts/axe.mjs` does), `collectPage` travels by itself and the rules run on
your side: `runSkriblyWcagRules(await page.evaluate(collectPage, {}), { lang })`.

## How another repository takes it

This folder is the home of the set. A consumer, Skribly's browser extension among them, keeps a copy and never edits it:

1. **Copy** the `.mjs` files and `fixtures/` from one commit or release tag of this repository, and write that commit and
   the SHA-256 of every file into a manifest beside the copy (`sourcePath` is `skills/wcag-audit/rules`, a fixture is
   `fixtures/<page>`). A check compares the copy with the manifest, and with the commit when a checkout is at hand.
2. **Run** `await run(document, { lang, snippetOf })` in the page after axe-core, in place of a collector of its own: two
   collectors would find two different sets of elements. `snippetOf` is where a consumer redacts:
   `(element) => redact(element.outerHTML)`. Put `findings` beside axe's violations, `needsReview` beside its incomplete
   results, and `version` beside the engine versions of the report.
3. **Focus the page first**: while a side panel or the developer tools have the window focus no page shows a focus
   ring, and the rule then says so in one line instead of failing every control.
4. **Prove it** on the fixtures: open each page of `fixtures/expected.json` at its viewport in a real browser and compare
   the selectors per rule, as `test/e2e/wcag-rules.test.mjs` of this repository does. jsdom has no layout, so a unit test
   there needs `walkFocus: false` and boxes of its own.

A caller that measures by itself can still pass its own lists to `runSkriblyWcagRules({ focusable, targets })`.

**Versions.** `RULE_SET_VERSION` is semantic: a patch changes no finding, a minor version adds a rule, an option or a
field, a major version changes what an existing rule finds on the same page or the shape of a result. A change to a rule
changes `fixtures/expected.json` in the same commit.

Sources: WCAG 2.2, https://www.w3.org/TR/WCAG22/ (2.4.3, 2.4.7, 2.4.11, 2.5.5 and 2.5.8), and the understanding page of
each criterion, linked by `helpUrl`.
