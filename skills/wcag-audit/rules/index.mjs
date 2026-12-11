/*
 * Entry point for Skribly's shared WCAG 2.2 rule set (W4-B-T03) combining focus-order (SC 2.4.3)
 * and target-size (SC 2.5.8). Always includes a non-compliance disclaimer in generated results.
 */

import { checkFocusOrder, FOCUS_ORDER_RULE } from './focus-order.mjs'
import { checkTargetSize, TARGET_SIZE_RULE } from './target-size.mjs'

export const AUDIT_DISCLAIMER =
  'Automated checks catch only a subset of accessibility issues. Zero findings does not establish legal conformance.'

export const SKRIBLY_WCAG_RULES = Object.freeze([FOCUS_ORDER_RULE, TARGET_SIZE_RULE])

export function runSkriblyWcagRules({ focusable = [], targets = [] }) {
  const findings = [...checkFocusOrder(focusable), ...checkTargetSize(targets)]
  return {
    disclaimer: AUDIT_DISCLAIMER,
    rules: SKRIBLY_WCAG_RULES,
    findings
  }
}

export { checkFocusOrder, checkTargetSize, FOCUS_ORDER_RULE, TARGET_SIZE_RULE }
