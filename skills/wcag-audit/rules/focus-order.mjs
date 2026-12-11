/*
 * Shared Skribly WCAG 2.2 focus-order rule (SC 2.4.3, W4-B-T03) used by both the wcag-audit skill
 * and the Skribly browser extension. Evaluates focusable element snapshots (selector, tabIndex,
 * bounding box) and flags positive tabindex values (> 0) as well as large backwards vertical jumps
 * that break predictable keyboard reading order.
 */

export const FOCUS_ORDER_RULE = Object.freeze({
  id: 'skribly-focus-order',
  wcag: '2.4.3',
  level: 'A',
  title: 'Predictable focus order (WCAG 2.2 SC 2.4.3)',
  reference: 'https://www.w3.org/WAI/WCAG22/Understanding/focus-order.html'
})

const BACKWARD_JUMP_THRESHOLD_PX = 160

export function checkFocusOrder(nodes) {
  const findings = []
  const visible = nodes.filter((node) => node && node.visible !== false && node.disabled !== true)

  for (const node of visible) {
    if (typeof node.tabIndex === 'number' && node.tabIndex > 0) {
      findings.push({
        ruleId: FOCUS_ORDER_RULE.id,
        wcag: FOCUS_ORDER_RULE.wcag,
        level: FOCUS_ORDER_RULE.level,
        reference: FOCUS_ORDER_RULE.reference,
        selector: node.selector,
        reason: `Positive tabindex (${node.tabIndex}) disrupts natural DOM focus order.`
      })
    }
  }

  for (let i = 1; i < visible.length; i += 1) {
    const prev = visible[i - 1]
    const curr = visible[i]
    if (!prev?.rect || !curr?.rect) continue
    const sameColumn = Math.abs(curr.rect.x - prev.rect.x) < 120
    const jumpedUp = prev.rect.y - curr.rect.y > BACKWARD_JUMP_THRESHOLD_PX
    if (sameColumn && jumpedUp) {
      findings.push({
        ruleId: FOCUS_ORDER_RULE.id,
        wcag: FOCUS_ORDER_RULE.wcag,
        level: FOCUS_ORDER_RULE.level,
        reference: FOCUS_ORDER_RULE.reference,
        selector: curr.selector,
        reason: `Focus jumps upward by ${Math.round(prev.rect.y - curr.rect.y)}px relative to previous focusable element (${prev.selector}).`
      })
    }
  }

  return findings
}
