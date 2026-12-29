/*
 * Shared Skribly WCAG 2.2 focus-visible rule (SC 2.4.7 Focus Visible), defined in this folder's README.md. Reads the
 * focus walk of collect.mjs, which compared the look of each control and of what surrounds it before and after it got
 * the focus. No change is a failure; a text field that shows only its cursor, and a focus the browser did not count
 * as keyboard focus, need a person. When the page had no window focus at all nothing can be said about any control,
 * so one line says that instead of one per control.
 */
import { findingsOf, isReported, occurrence } from './finding.mjs'
import { RULE_TEXTS } from './texts.mjs'

const RULE_ID = 'skribly.focus-appearance-visible'

export const FOCUS_VISIBLE_RULE = Object.freeze({
  ruleId: RULE_ID,
  impact: 'serious',
  standardRefs: Object.freeze(['WCAG22:2.4.7']),
  title: RULE_TEXTS.en[RULE_ID].title,
  helpUrl: 'https://www.w3.org/WAI/WCAG22/Understanding/focus-visible.html'
})

export function checkFocusVisible(walk, { pageFocused = true, lang } = {}) {
  const steps = (walk ?? []).filter((step) => step.focus === 'kept')
  if (!pageFocused) {
    const page = { selector: 'html', snippet: '<html>' }
    const line = steps.length ? [occurrence(FOCUS_VISIBLE_RULE, page, 'unfocusedPage', {}, lang)] : []
    return { findings: [], needsReview: findingsOf(FOCUS_VISIBLE_RULE, line, lang) }
  }
  const failing = []
  const review = []
  for (const step of steps) {
    if (step.indicator !== 'none' || !isReported(step)) continue
    if (!step.keyboardFocus) review.push(occurrence(FOCUS_VISIBLE_RULE, step, 'pointer', {}, lang))
    else if (step.textField) review.push(occurrence(FOCUS_VISIBLE_RULE, step, 'caret', {}, lang))
    else {
      const key = !step.outline || step.outline === 'none' ? 'fails' : 'unchanged'
      failing.push(occurrence(FOCUS_VISIBLE_RULE, step, key, { outline: step.outline }, lang))
    }
  }
  return {
    findings: findingsOf(FOCUS_VISIBLE_RULE, failing, lang),
    needsReview: findingsOf(FOCUS_VISIBLE_RULE, review, lang)
  }
}
