/*
 * Unit tests for Skribly's shared WCAG 2.2 rule set (W4-B-T03): verifies focus-order (SC 2.4.3)
 * positive tabindex and 240 px same-landmark backward jumps, target-size (SC 2.5.8) 24x24 px
 * minimum with circle-vs-rectangle spacing checks and inline link needs-review reporting, and
 * AuditReportV1 finding shape conformance with the mandatory non-compliance disclaimer.
 */

import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import {
  AUDIT_DISCLAIMER,
  FOCUS_ORDER_RULE,
  TARGET_SIZE_RULE,
  checkFocusOrder,
  checkTargetSize,
  runSkriblyWcagRules
} from '../skills/wcag-audit/rules/index.mjs'

const ALLOWED_IMPACTS = new Set(['critical', 'serious', 'moderate', 'minor'])
const ALLOWED_FINDING_KEYS = new Set(['ruleId', 'impact', 'standardRefs', 'title', 'helpUrl', 'occurrences'])
const ALLOWED_OCCURRENCE_KEYS = new Set(['selector', 'snippet', 'failureSummary'])

function assertAuditReportV1FindingShape(finding) {
  for (const key of Object.keys(finding)) {
    assert.ok(ALLOWED_FINDING_KEYS.has(key), `unexpected finding key: ${key}`)
  }
  assert.equal(typeof finding.ruleId, 'string')
  assert.ok(ALLOWED_IMPACTS.has(finding.impact), `invalid impact: ${finding.impact}`)
  assert.ok(Array.isArray(finding.standardRefs) && finding.standardRefs.length > 0)
  assert.equal(typeof finding.title, 'string')
  assert.ok(finding.helpUrl.startsWith('https://'))
  assert.ok(Array.isArray(finding.occurrences) && finding.occurrences.length > 0)
  for (const occ of finding.occurrences) {
    for (const key of Object.keys(occ)) {
      assert.ok(ALLOWED_OCCURRENCE_KEYS.has(key), `unexpected occurrence key: ${key}`)
    }
    assert.equal(typeof occ.selector, 'string')
    assert.equal(typeof occ.snippet, 'string')
    assert.ok(occ.snippet.length <= 500)
  }
}

describe('shared Skribly WCAG 2.2 rules (W4-B-T03)', () => {
  it('flags positive tabindex and >240px backward jumps inside the same landmark only', () => {
    const findings = checkFocusOrder([
      {
        selector: 'button#a',
        snippet: '<button id="a">A</button>',
        tabIndex: 0,
        landmark: 'main',
        rect: { x: 20, y: 400, width: 80, height: 32 }
      },
      {
        selector: 'button#b',
        snippet: '<button id="b" tabindex="3">B</button>',
        tabIndex: 3,
        landmark: 'main',
        rect: { x: 260, y: 120, width: 80, height: 32 }
      },
      {
        selector: 'button#other-landmark',
        snippet: '<button id="other-landmark">Nav</button>',
        tabIndex: 0,
        landmark: 'nav',
        rect: { x: 20, y: 20, width: 80, height: 32 }
      }
    ])
    assert.equal(findings.length, 1)
    const finding = findings[0]
    assertAuditReportV1FindingShape(finding)
    assert.equal(finding.ruleId, FOCUS_ORDER_RULE.ruleId)
    assert.deepEqual(finding.standardRefs, ['WCAG22:2.4.3'])
    assert.equal(finding.occurrences.length, 2)
    assert.match(finding.occurrences[0].failureSummary, /Positive tabindex/u)
    assert.match(finding.occurrences[1].failureSummary, /jumps backward vertically/u)
  })

  it('ignores backward jumps <= 240px inside the same landmark', () => {
    const findings = checkFocusOrder([
      { selector: 'button#a', tabIndex: 0, landmark: 'main', rect: { x: 20, y: 300, width: 80, height: 32 } },
      { selector: 'button#b', tabIndex: 0, landmark: 'main', rect: { x: 20, y: 100, width: 80, height: 32 } }
    ])
    assert.equal(findings.length, 0)
  })

  it('flags 16x16 icon next to a 200px wide button when its 24px spacing circle intersects the button rect', () => {
    const result = checkTargetSize([
      {
        selector: 'button#icon',
        snippet: '<button id="icon">x</button>',
        rect: { x: 10, y: 10, width: 16, height: 16 }
      },
      {
        selector: 'button#wide',
        snippet: '<button id="wide">Save changes</button>',
        rect: { x: 28, y: 6, width: 200, height: 32 }
      }
    ])
    assert.equal(result.findings.length, 1)
    const finding = result.findings[0]
    assertAuditReportV1FindingShape(finding)
    assert.equal(finding.ruleId, TARGET_SIZE_RULE.ruleId)
    assert.deepEqual(finding.standardRefs, ['WCAG22:2.5.8'])
    assert.deepEqual(
      finding.occurrences.map((o) => o.selector),
      ['button#icon']
    )
  })

  it('flags two undersized targets whose 24px circles overlap without touching the other rectangle', () => {
    const result = checkTargetSize([
      { selector: 'button#a', snippet: '<button id="a">a</button>', rect: { x: 0, y: 0, width: 12, height: 12 } },
      { selector: 'button#b', snippet: '<button id="b">b</button>', rect: { x: 20, y: 0, width: 12, height: 12 } }
    ])
    assert.equal(result.findings.length, 1)
    assert.deepEqual(result.findings[0].occurrences.map((o) => o.selector).sort(), ['button#a', 'button#b'])
  })

  it('reports undersized inline text links as needsReview and passes well-spaced targets', () => {
    const result = checkTargetSize([
      {
        selector: 'a.inline',
        snippet: '<a class="inline" href="/x">read</a>',
        inline: true,
        rect: { x: 10, y: 12, width: 14, height: 14 }
      },
      {
        selector: 'button#spaced',
        snippet: '<button id="spaced">+</button>',
        rect: { x: 200, y: 200, width: 18, height: 18 }
      },
      {
        selector: 'button#large',
        snippet: '<button id="large">OK</button>',
        rect: { x: 100, y: 100, width: 32, height: 32 }
      }
    ])
    assert.equal(result.findings.length, 0)
    assert.equal(result.needsReview.length, 1)
    assertAuditReportV1FindingShape(result.needsReview[0])
    assert.deepEqual(
      result.needsReview[0].occurrences.map((o) => o.selector),
      ['a.inline']
    )
  })

  it('always includes the automated-check disclaimer in combined rule output', () => {
    const result = runSkriblyWcagRules({ focusable: [], targets: [] })
    assert.equal(result.findings.length, 0)
    assert.equal(result.needsReview.length, 0)
    assert.equal(result.disclaimer, AUDIT_DISCLAIMER)
    assert.match(result.disclaimer, /not a legal compliance statement/u)
  })
})
