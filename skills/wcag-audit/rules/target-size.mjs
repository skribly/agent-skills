/*
 * Shared Skribly WCAG 2.2 target-size rule (SC 2.5.8 Target Size Minimum, W4-B-T03) matching
 * skribly/extension .docs/reference/skribly-wcag-rules.md. Flags visible interactive targets
 * smaller than 24x24 CSS px unless a 24 px diameter circle centered on the target intersects
 * neither any other target bounding box nor the 24 px circle of another undersized target.
 * Inline text links smaller than 24x24 CSS px are reported as needs-review rather than fails.
 */

export const TARGET_SIZE_RULE = Object.freeze({
  ruleId: 'skribly.target-size-minimum',
  impact: 'serious',
  standardRefs: Object.freeze(['WCAG22:2.5.8']),
  minPx: 24,
  title: 'Interactive target smaller than 24 x 24 CSS pixels',
  helpUrl: 'https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum.html'
})

const SPACING_RADIUS_PX = TARGET_SIZE_RULE.minPx / 2
const MAX_SNIPPET_LEN = 500

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value))
}

function centerOf(rect) {
  return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 }
}

function isUndersized(rect) {
  return rect.width < TARGET_SIZE_RULE.minPx || rect.height < TARGET_SIZE_RULE.minPx
}

function circleIntersectsRect(center, radius, rect) {
  const closestX = clamp(center.x, rect.x, rect.x + rect.width)
  const closestY = clamp(center.y, rect.y, rect.y + rect.height)
  return Math.hypot(center.x - closestX, center.y - closestY) < radius
}

function hasSufficientSpacing(target, allTargets) {
  const c1 = centerOf(target.rect)
  for (const other of allTargets) {
    if (other === target || !other?.rect) continue
    if (circleIntersectsRect(c1, SPACING_RADIUS_PX, other.rect)) {
      return false
    }
    if (isUndersized(other.rect)) {
      const c2 = centerOf(other.rect)
      if (Math.hypot(c1.x - c2.x, c1.y - c2.y) < TARGET_SIZE_RULE.minPx) {
        return false
      }
    }
  }
  return true
}

function toSnippet(target) {
  const raw = typeof target.snippet === 'string' && target.snippet.length > 0 ? target.snippet : `<${target.selector}>`
  return raw.slice(0, MAX_SNIPPET_LEN)
}

function buildFinding(occurrences) {
  return {
    ruleId: TARGET_SIZE_RULE.ruleId,
    impact: TARGET_SIZE_RULE.impact,
    standardRefs: [...TARGET_SIZE_RULE.standardRefs],
    title: TARGET_SIZE_RULE.title,
    helpUrl: TARGET_SIZE_RULE.helpUrl,
    occurrences
  }
}

export function checkTargetSize(targets) {
  const violationOccurrences = []
  const needsReviewOccurrences = []
  const interactive = targets.filter((t) => t && t.visible !== false && t.disabled !== true && t.rect)

  for (const target of interactive) {
    const { width, height } = target.rect
    if (!isUndersized(target.rect)) continue

    if (target.inline === true) {
      needsReviewOccurrences.push({
        selector: target.selector,
        snippet: toSnippet(target),
        failureSummary: `Inline text link is ${Math.round(width)} x ${Math.round(height)} CSS px; confirm WCAG 2.5.8 inline exception applies.`
      })
      continue
    }

    if (hasSufficientSpacing(target, interactive)) continue

    violationOccurrences.push({
      selector: target.selector,
      snippet: toSnippet(target),
      failureSummary: `Rendered box is ${Math.round(width)} x ${Math.round(height)} CSS px (< 24 x 24 CSS px) and its 24 px spacing circle intersects an adjacent target.`
    })
  }

  return {
    findings: violationOccurrences.length > 0 ? [buildFinding(violationOccurrences)] : [],
    needsReview: needsReviewOccurrences.length > 0 ? [buildFinding(needsReviewOccurrences)] : []
  }
}
