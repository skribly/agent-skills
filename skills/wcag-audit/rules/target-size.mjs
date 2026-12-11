/*
 * Shared Skribly WCAG 2.2 target-size rule (SC 2.5.8 Target Size Minimum, W4-B-T03) used by both
 * the wcag-audit skill and the Skribly browser extension. Flags interactive controls smaller than
 * 24x24 CSS px unless exempted as inline text links or sufficiently spaced (>= 24px center-to-center
 * clearance from every neighboring interactive target).
 */

export const TARGET_SIZE_RULE = Object.freeze({
  id: 'skribly-target-size',
  wcag: '2.5.8',
  level: 'AA',
  minPx: 24,
  title: 'Target size minimum 24x24 CSS px (WCAG 2.2 SC 2.5.8)',
  reference: 'https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum.html'
})

function centerOf(rect) {
  return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 }
}

function hasSufficientSpacing(target, allTargets) {
  const c1 = centerOf(target.rect)
  for (const other of allTargets) {
    if (other === target || !other?.rect) continue
    const c2 = centerOf(other.rect)
    const dist = Math.hypot(c1.x - c2.x, c1.y - c2.y)
    if (dist < TARGET_SIZE_RULE.minPx) {
      return false
    }
  }
  return true
}

export function checkTargetSize(targets) {
  const findings = []
  const interactive = targets.filter((t) => t && t.visible !== false && t.disabled !== true && t.rect)

  for (const target of interactive) {
    if (target.inline === true) continue
    const { width, height } = target.rect
    if (width >= TARGET_SIZE_RULE.minPx && height >= TARGET_SIZE_RULE.minPx) continue
    if (hasSufficientSpacing(target, interactive)) continue
    findings.push({
      ruleId: TARGET_SIZE_RULE.id,
      wcag: TARGET_SIZE_RULE.wcag,
      level: TARGET_SIZE_RULE.level,
      reference: TARGET_SIZE_RULE.reference,
      selector: target.selector,
      reason: `Interactive target is ${Math.round(width)}x${Math.round(height)}px (< 24x24px) without 24px spacing from adjacent targets.`
    })
  }

  return findings
}
