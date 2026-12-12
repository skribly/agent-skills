# Shared WCAG 2.2 rules

Two checks that `axe-core` does not make, because they depend on layout geometry and on the focus order. Each emits a
finding in the `AuditReportV1` shape (`ruleId`, `impact`, `standardRefs`, `title`, `helpUrl`, `occurrences` with
`selector`, `snippet` and `failureSummary`), and every report carries the disclaimer that an automated check is not a
compliance statement.

| Rule id | WCAG 2.2 | Impact | What it flags |
| --- | --- | --- | --- |
| `skribly.target-size-minimum` | 2.5.8 Target Size (Minimum), AA | `serious` | A visible interactive target (`a[href]`, `button`, `input`, `select`, `textarea`, `[role="button"]`, `[tabindex="0"]`) smaller than 24 x 24 CSS px, unless a 24 px circle centred on it intersects neither another target's box nor the 24 px circle of another undersized target. An inline text link under 24 x 24 is `needs-review`, not a failure. |
| `skribly.focus-order-visual-jump` | 2.4.3 Focus Order, A | `moderate` | A positive `tabindex` (above 0), and a backward visual jump of more than 240 px (`y_next < y_prev - 240`) between consecutive tab stops inside the same landmark. The input must be the tab stops in sequential focus order. |

`index.mjs` runs both. Today the Skribly browser extension runs these rules (it vendors this folder and checks the
bytes); this skill's `scripts/axe.mjs` does not call them yet.

Sources: WCAG 2.2, https://www.w3.org/TR/WCAG22/ (2.4.3 and 2.5.8).
