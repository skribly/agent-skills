/*
 * Shared Skribly WCAG 2.2 focus-order rule (SC 2.4.3 Focus Order, W4-B-T03), defined in this
 * folder's README.md. Flags positive tabindex (> 0) attributes and large backward vertical jumps
 * (y_next < y_prev - 240 px) across consecutive tab stops inside the same landmark container,
 * emitting the AuditReportV1 finding shape. The input must be the tab stops in sequential focus order.
 */

export const FOCUS_ORDER_RULE = Object.freeze({
  ruleId: 'skribly.focus-order-visual-jump',
  impact: 'moderate',
  standardRefs: Object.freeze(['WCAG22:2.4.3']),
  backwardJumpThresholdPx: 240,
  title: 'Focus order has positive tabindex or large backward visual jump',
  helpUrl: 'https://www.w3.org/WAI/WCAG22/Understanding/focus-order.html'
})

const MAX_SNIPPET_LEN = 500

function toSnippet(node) {
  const raw = typeof node.snippet === 'string' && node.snippet.length > 0 ? node.snippet : `<${node.selector}>`
  return raw.slice(0, MAX_SNIPPET_LEN)
}

function landmarkOf(node) {
  return typeof node.landmark === 'string' && node.landmark.length > 0 ? node.landmark : 'document'
}

export function checkFocusOrder(nodes) {
  const occurrences = []
  const visible = nodes.filter((node) => node && node.visible !== false && node.disabled !== true)

  for (const node of visible) {
    if (typeof node.tabIndex === 'number' && node.tabIndex > 0) {
      occurrences.push({
        selector: node.selector,
        snippet: toSnippet(node),
        failureSummary: `Positive tabindex (${node.tabIndex}) disrupts natural DOM focus order.`
      })
    }
  }

  for (let i = 1; i < visible.length; i += 1) {
    const prev = visible[i - 1]
    const curr = visible[i]
    if (!prev?.rect || !curr?.rect) continue
    if (landmarkOf(prev) !== landmarkOf(curr)) continue
    if (curr.rect.y < prev.rect.y - FOCUS_ORDER_RULE.backwardJumpThresholdPx) {
      occurrences.push({
        selector: curr.selector,
        snippet: toSnippet(curr),
        failureSummary: `Focus jumps backward vertically by ${Math.round(prev.rect.y - curr.rect.y)} CSS px inside landmark "${landmarkOf(curr)}" after ${prev.selector}.`
      })
    }
  }

  if (occurrences.length === 0) {
    return []
  }

  return [
    {
      ruleId: FOCUS_ORDER_RULE.ruleId,
      impact: FOCUS_ORDER_RULE.impact,
      standardRefs: [...FOCUS_ORDER_RULE.standardRefs],
      title: FOCUS_ORDER_RULE.title,
      helpUrl: FOCUS_ORDER_RULE.helpUrl,
      occurrences
    }
  ]
}
