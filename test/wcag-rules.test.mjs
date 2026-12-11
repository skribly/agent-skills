/*
 * Unit tests for Skribly's shared WCAG 2.2 rule set (W4-B-T03): verifies focus-order (SC 2.4.3)
 * positive tabindex and upward jump detection, target-size (SC 2.5.8) 24x24px minimum with inline
 * and 24px spacing exemptions, and the mandatory non-conformance disclaimer.
 */

import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import {
  AUDIT_DISCLAIMER,
  checkFocusOrder,
  checkTargetSize,
  runSkriblyWcagRules
} from '../skills/wcag-audit/rules/index.mjs'

describe('shared Skribly WCAG 2.2 rules (W4-B-T03)', () => {
  it('flags positive tabindex and large upward focus jumps with SC 2.4.3 reference', () => {
    const findings = checkFocusOrder([
      { selector: 'button#a', tabIndex: 0, rect: { x: 20, y: 300, width: 80, height: 32 } },
      { selector: 'button#b', tabIndex: 3, rect: { x: 20, y: 40, width: 80, height: 32 } }
    ])
    assert.equal(findings.length, 2)
    assert.equal(findings[0]?.wcag, '2.4.3')
    assert.match(findings[0]?.reason ?? '', /Positive tabindex/u)
    assert.match(findings[1]?.reason ?? '', /jumps upward/u)
  })

  it('flags undersized adjacent targets (<24x24px) while exempting inline links and spaced targets', () => {
    const findings = checkTargetSize([
      { selector: 'button#tiny1', rect: { x: 10, y: 10, width: 16, height: 16 } },
      { selector: 'button#tiny2', rect: { x: 28, y: 10, width: 16, height: 16 } },
      { selector: 'a.inline', inline: true, rect: { x: 10, y: 12, width: 14, height: 14 } },
      { selector: 'button#spaced', rect: { x: 200, y: 200, width: 18, height: 18 } },
      { selector: 'button#large', rect: { x: 100, y: 100, width: 32, height: 32 } }
    ])
    assert.deepEqual(
      findings.map((f) => [f.selector, f.wcag]),
      [
        ['button#tiny1', '2.5.8'],
        ['button#tiny2', '2.5.8']
      ]
    )
  })

  it('always includes the automated-check disclaimer in combined rule output', () => {
    const result = runSkriblyWcagRules({ focusable: [], targets: [] })
    assert.equal(result.findings.length, 0)
    assert.equal(result.disclaimer, AUDIT_DISCLAIMER)
    assert.match(result.disclaimer, /does not establish legal conformance/u)
  })
})
