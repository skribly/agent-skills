/*
 * Shared Skribly WCAG 2.2 focus-order rule (SC 2.4.3 Focus Order, W4-B-T03), defined in this
 * folder's README.md. Flags positive tabindex (> 0) attributes and large backward vertical jumps
 * (y_next < y_prev - 240 px) across consecutive tab stops inside the same landmark container,
 * emitting the AuditReportV1 finding shape. The input must be the tab stops in sequential focus order.
 * checkFocusMoves reads the focus walk: a page that takes the focus away from its controls (a focus
 * trap or a script) is one needs-review line that names the first control and how many there were.
 */
import { findingsOf, isReported, occurrence } from './finding.mjs'
import { RULE_TEXTS } from './texts.mjs'

const RULE_ID = 'skribly.focus-order-visual-jump'

export const FOCUS_ORDER_RULE = Object.freeze({
  ruleId: RULE_ID,
  impact: 'moderate',
  standardRefs: Object.freeze(['WCAG22:2.4.3']),
  backwardJumpThresholdPx: 240,
  title: RULE_TEXTS.en[RULE_ID].title,
  helpUrl: 'https://www.w3.org/WAI/WCAG22/Understanding/focus-order.html'
})

function landmarkOf(node) {
  return typeof node.landmark === 'string' && node.landmark.length > 0 ? node.landmark : 'document'
}

export function checkFocusOrder(nodes, { lang } = {}) {
  const occurrences = []
  const visible = nodes.filter((node) => node && node.visible !== false && node.disabled !== true)
  const add = (node, key, values) => {
    if (isReported(node)) occurrences.push(occurrence(FOCUS_ORDER_RULE, node, key, values, lang))
  }

  for (const node of visible) {
    if (typeof node.tabIndex === 'number' && node.tabIndex > 0) add(node, 'positive', { tabIndex: node.tabIndex })
  }

  for (let i = 1; i < visible.length; i += 1) {
    const prev = visible[i - 1]
    const curr = visible[i]
    if (!prev?.rect || !curr?.rect) continue
    if (landmarkOf(prev) !== landmarkOf(curr)) continue
    if (curr.rect.y < prev.rect.y - FOCUS_ORDER_RULE.backwardJumpThresholdPx) {
      add(curr, 'jump', {
        distance: Math.round(prev.rect.y - curr.rect.y),
        landmark: landmarkOf(curr),
        previous: prev.selector
      })
    }
  }

  return findingsOf(FOCUS_ORDER_RULE, occurrences, lang)
}

export function checkFocusMoves(walk, { lang } = {}) {
  const moved = (walk ?? []).filter((step) => step.focus === 'moved' && isReported(step))
  if (moved.length === 0) return []
  const values = { to: moved[0].movedTo || 'document', count: moved.length }
  return findingsOf(FOCUS_ORDER_RULE, [occurrence(FOCUS_ORDER_RULE, moved[0], 'moved', values, lang)], lang)
}
