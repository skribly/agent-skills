/*
 * Shared Skribly touch-target rule (SC 2.5.5 Target Size Enhanced, level AAA, and Skribly's phone standard), defined
 * in this folder's README.md. On a screen up to 480 CSS px wide it lists the touch controls smaller than 44x44 CSS
 * px. It is advice, so it only ever returns needs-review: an inline text link, a control whose label is 44x44 CSS px,
 * and a control that already fails the 24x24 px minimum are left out.
 */
import { findingsOf, isReported, occurrence } from './finding.mjs'
import { checkTargetSize, isSmallerThan, isTarget, sizeOf } from './target-size.mjs'
import { RULE_TEXTS } from './texts.mjs'

const RULE_ID = 'skribly.touch-target-recommended'

export const TOUCH_TARGET_RULE = Object.freeze({
  ruleId: RULE_ID,
  impact: 'moderate',
  standardRefs: Object.freeze(['WCAG22:2.5.5']),
  recommendedPx: 44,
  maxViewportPx: 480,
  title: RULE_TEXTS.en[RULE_ID].title,
  helpUrl: 'https://www.w3.org/WAI/WCAG22/Understanding/target-size-enhanced.html'
})

export function checkTouchTargets(targets, { viewport, lang } = {}) {
  const width = viewport?.width
  if (typeof width !== 'number' || width > TOUCH_TARGET_RULE.maxViewportPx) return { findings: [], needsReview: [] }
  const failing = new Set(checkTargetSize(targets).findings.flatMap((f) => f.occurrences.map((o) => o.selector)))
  const small = (rect) => isSmallerThan(rect, TOUCH_TARGET_RULE.recommendedPx)
  const advice = targets
    .filter((t) => isTarget(t) && isReported(t) && t.inline !== true && small(t.rect))
    .filter((t) => !(t.labelRect && !small(t.labelRect)) && !failing.has(t.selector))
    .map((t) => occurrence(TOUCH_TARGET_RULE, t, 'advice', { ...sizeOf(t.rect), viewport: Math.round(width) }, lang))
  return { findings: [], needsReview: findingsOf(TOUCH_TARGET_RULE, advice, lang) }
}
