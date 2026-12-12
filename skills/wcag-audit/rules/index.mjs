/*
 * Entry point for Skribly's shared WCAG 2.2 rule set (W4-B-T03) combining focus-order (SC 2.4.3)
 * and target-size (SC 2.5.8). Emits findings in the canonical AuditReportV1 finding shape and
 * always includes the mandatory automated-check non-compliance disclaimer.
 */

import { checkFocusOrder, FOCUS_ORDER_RULE } from './focus-order.mjs'
import { checkTargetSize, TARGET_SIZE_RULE } from './target-size.mjs'

export const AUDIT_DISCLAIMER =
  'Automated checks detect only a subset of accessibility, performance, SEO, and privacy issues. A passing report is not a legal compliance statement (WCAG, EAA, Polish Digital Accessibility Act, GDPR, or ePrivacy).'

export const SKRIBLY_WCAG_RULES = Object.freeze([FOCUS_ORDER_RULE, TARGET_SIZE_RULE])

export function runSkriblyWcagRules({ focusable = [], targets = [] }) {
  const focusFindings = checkFocusOrder(focusable)
  const targetResult = checkTargetSize(targets)
  return {
    disclaimer: AUDIT_DISCLAIMER,
    rules: SKRIBLY_WCAG_RULES,
    findings: [...focusFindings, ...targetResult.findings],
    needsReview: [...targetResult.needsReview]
  }
}

export { checkFocusOrder, checkTargetSize, FOCUS_ORDER_RULE, TARGET_SIZE_RULE }
