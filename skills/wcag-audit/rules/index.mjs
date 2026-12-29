/*
 * Entry point for Skribly's shared WCAG 2.2 rule set (W4-B-T03): target size (SC 2.5.8) and the touch size advice
 * (SC 2.5.5), focus not obscured (SC 2.4.11), focus order (SC 2.4.3) and focus visible (SC 2.4.7). `run(document,
 * options)` audits the page it is called in; collectPage and runSkriblyWcagRules are its two halves, for a caller that
 * reads the page in one place and judges it in another. Findings have the canonical AuditReportV1 finding shape in
 * English or Polish (`lang`), and every result carries the mandatory automated-check non-compliance disclaimer.
 */

import { collectPage } from './collect.mjs'
import { checkFocusObscured, FOCUS_NOT_OBSCURED_RULE } from './focus-obscured.mjs'
import { checkFocusMoves, checkFocusOrder, FOCUS_ORDER_RULE } from './focus-order.mjs'
import { checkFocusVisible, FOCUS_VISIBLE_RULE } from './focus-visible.mjs'
import { checkTargetSize, TARGET_SIZE_RULE } from './target-size.mjs'
import { DISCLAIMERS, disclaimer } from './texts.mjs'
import { checkTouchTargets, TOUCH_TARGET_RULE } from './touch-target.mjs'

export const RULE_SET_VERSION = '1.0.0'

export const AUDIT_DISCLAIMER = DISCLAIMERS.en

export const SKRIBLY_WCAG_RULES = Object.freeze([
  FOCUS_ORDER_RULE,
  TARGET_SIZE_RULE,
  TOUCH_TARGET_RULE,
  FOCUS_NOT_OBSCURED_RULE,
  FOCUS_VISIBLE_RULE
])

export function runSkriblyWcagRules(page, { lang } = {}) {
  const { focusable = [], targets = [], walk = [], viewport, pageFocused, coverage } = page
  const size = checkTargetSize(targets, { lang })
  const touch = checkTouchTargets(targets, { viewport, lang })
  const obscured = checkFocusObscured(walk, { lang })
  const visible = checkFocusVisible(walk, { pageFocused, lang })
  return {
    version: RULE_SET_VERSION,
    disclaimer: disclaimer(lang),
    rules: SKRIBLY_WCAG_RULES,
    ...(coverage ? { coverage } : {}),
    findings: [...checkFocusOrder(focusable, { lang }), ...size.findings, ...obscured.findings, ...visible.findings],
    needsReview: [
      ...checkFocusMoves(walk, { lang }),
      ...size.needsReview,
      ...touch.needsReview,
      ...obscured.needsReview,
      ...visible.needsReview
    ]
  }
}

export async function run(root = globalThis.document, { lang, ...options } = {}) {
  return runSkriblyWcagRules(await collectPage(options, root), { lang })
}

export {
  checkFocusMoves,
  checkFocusObscured,
  checkFocusOrder,
  checkFocusVisible,
  checkTargetSize,
  checkTouchTargets,
  collectPage,
  FOCUS_NOT_OBSCURED_RULE,
  FOCUS_ORDER_RULE,
  FOCUS_VISIBLE_RULE,
  TARGET_SIZE_RULE,
  TOUCH_TARGET_RULE
}
