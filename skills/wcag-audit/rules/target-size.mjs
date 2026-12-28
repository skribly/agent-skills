/*
 * Shared Skribly WCAG 2.2 target-size rule (SC 2.5.8 Target Size Minimum, W4-B-T03), defined in
 * this folder's README.md. Flags visible interactive targets
 * smaller than 24x24 CSS px unless a 24 px diameter circle centered on the target intersects
 * neither any other target bounding box nor the 24 px circle of another undersized target.
 * Inline text links and native controls at the browser's own size smaller than 24x24 CSS px are
 * reported as needs-review rather than fails. A control whose label is itself a target of 24x24
 * CSS px (`labelRect`) passes: the label does the same thing (the equivalent exception). Only
 * targets of the same `layer` are neighbours: fixed content floats over whatever is scrolled under it.
 */
import { findingsOf, isReported, occurrence } from './finding.mjs'
import { RULE_TEXTS } from './texts.mjs'

const RULE_ID = 'skribly.target-size-minimum'

export const TARGET_SIZE_RULE = Object.freeze({
  ruleId: RULE_ID,
  impact: 'serious',
  standardRefs: Object.freeze(['WCAG22:2.5.8']),
  minPx: 24,
  title: RULE_TEXTS.en[RULE_ID].title,
  helpUrl: 'https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum.html'
})

const SPACING_RADIUS_PX = TARGET_SIZE_RULE.minPx / 2

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value))
}

function centerOf(rect) {
  return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 }
}

export function isSmallerThan(rect, size) {
  return rect.width < size || rect.height < size
}

const isUndersized = (rect) => isSmallerThan(rect, TARGET_SIZE_RULE.minPx)

function circleIntersectsRect(center, radius, rect) {
  const closestX = clamp(center.x, rect.x, rect.x + rect.width)
  const closestY = clamp(center.y, rect.y, rect.y + rect.height)
  return Math.hypot(center.x - closestX, center.y - closestY) < radius
}

function hasSufficientSpacing(target, allTargets) {
  const c1 = centerOf(target.rect)
  for (const other of allTargets) {
    if (other === target || !other?.rect || (other.layer ?? '') !== (target.layer ?? '')) continue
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

export const isTarget = (t) => Boolean(t && t.visible !== false && t.disabled !== true && t.rect)

export const sizeOf = ({ width, height }) => ({ width: Math.round(width), height: Math.round(height) })

export function checkTargetSize(targets, { lang } = {}) {
  const violations = []
  const review = []
  const interactive = targets.filter(isTarget)

  for (const target of interactive) {
    if (!isReported(target) || !isUndersized(target.rect)) continue
    if (target.labelRect && !isUndersized(target.labelRect)) continue
    if (target.inline === true) {
      review.push(occurrence(TARGET_SIZE_RULE, target, 'inline', sizeOf(target.rect), lang))
      continue
    }
    if (hasSufficientSpacing(target, interactive)) continue
    if (target.native === true) review.push(occurrence(TARGET_SIZE_RULE, target, 'native', sizeOf(target.rect), lang))
    else violations.push(occurrence(TARGET_SIZE_RULE, target, 'fails', sizeOf(target.rect), lang))
  }

  return {
    findings: findingsOf(TARGET_SIZE_RULE, violations, lang),
    needsReview: findingsOf(TARGET_SIZE_RULE, review, lang)
  }
}
