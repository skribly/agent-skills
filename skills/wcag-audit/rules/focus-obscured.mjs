/*
 * Shared Skribly WCAG 2.2 focus-not-obscured rule (SC 2.4.11 Focus Not Obscured Minimum), defined in this folder's
 * README.md. Reads the focus walk of collect.mjs: a control that every sampled point of its box shows behind fixed or
 * sticky content while it has the focus fails; behind content that may be see-through, or that covers only a part of
 * the points while something else covers the rest, it needs a person.
 */
import { findingsOf, isReported, occurrence } from './finding.mjs'
import { RULE_TEXTS } from './texts.mjs'

const RULE_ID = 'skribly.focus-not-obscured'

export const FOCUS_NOT_OBSCURED_RULE = Object.freeze({
  ruleId: RULE_ID,
  impact: 'serious',
  standardRefs: Object.freeze(['WCAG22:2.4.11']),
  title: RULE_TEXTS.en[RULE_ID].title,
  helpUrl: 'https://www.w3.org/WAI/WCAG22/Understanding/focus-not-obscured-minimum.html'
})

export function checkFocusObscured(walk, { lang } = {}) {
  const pick = (state, key) =>
    (walk ?? [])
      .filter((step) => step.obscured?.state === state && isReported(step))
      .map((step) => occurrence(FOCUS_NOT_OBSCURED_RULE, step, key, { cover: step.obscured.cover }, lang))
  return {
    findings: findingsOf(FOCUS_NOT_OBSCURED_RULE, pick('hidden', 'fails'), lang),
    needsReview: findingsOf(FOCUS_NOT_OBSCURED_RULE, pick('unclear', 'ambiguous'), lang)
  }
}
