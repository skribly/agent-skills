/*
 * Unit tests of the shared WCAG 2.2 rule set as one package: the five rules and their definitions, the English and
 * Polish texts with the same keys and placeholders, the rules over what the page collector read (focus walk, touch
 * size, exceptions, audited part), the fixture pages against expected.json, the collector as a function that carries
 * nothing from its module, and the report axe.mjs prints. The fixtures run in a browser in test/e2e/wcag-rules.test.mjs.
 */

import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import {
  checkFocusMoves,
  checkFocusObscured,
  checkFocusOrder,
  checkFocusVisible,
  checkTargetSize,
  checkTouchTargets,
  collectPage,
  RULE_SET_VERSION,
  run,
  runSkriblyWcagRules,
  SKRIBLY_WCAG_RULES
} from '../skills/wcag-audit/rules/index.mjs'
import { DISCLAIMERS, RULE_TEXTS, ruleText } from '../skills/wcag-audit/rules/texts.mjs'
import { formatShared } from '../skills/wcag-audit/scripts/axe.mjs'
import { REPO } from './helpers.mjs'

const RULES = path.join(REPO, 'skills', 'wcag-audit', 'rules')
const box = (x, y, width, height) => ({ x, y, width, height })
const selectors = (findings) => findings.flatMap((f) => f.occurrences.map((o) => o.selector))
const step = (selector, more = {}) => ({
  selector,
  snippet: `<button id="${selector.slice(1)}">x</button>`,
  focus: 'kept',
  indicator: 'seen',
  outline: 'none',
  keyboardFocus: true,
  textField: false,
  obscured: { state: 'visible' },
  ...more
})

const emptyPage = () => {
  const view = { innerWidth: 1280, innerHeight: 800, scrollX: 0, scrollY: 0 }
  return { nodeType: 9, defaultView: view, querySelectorAll: () => [] }
}

describe('the shared WCAG rule set as one package', () => {
  it('defines five rules, each with a WCAG reference, an impact and a page of the criterion', () => {
    assert.deepEqual(SKRIBLY_WCAG_RULES.map((r) => r.ruleId).toSorted(), [
      'skribly.focus-appearance-visible',
      'skribly.focus-not-obscured',
      'skribly.focus-order-visual-jump',
      'skribly.target-size-minimum',
      'skribly.touch-target-recommended'
    ])
    const readme = readFileSync(path.join(RULES, 'README.md'), 'utf8')
    for (const rule of SKRIBLY_WCAG_RULES) {
      assert.match(rule.standardRefs.join(), /^WCAG22:\d\.\d\.\d+$/)
      assert.match(rule.impact, /^(critical|serious|moderate|minor)$/)
      assert.match(rule.helpUrl, /^https:\/\/www\.w3\.org\/WAI\/WCAG22\/Understanding\//)
      assert.ok(readme.includes(`\`${rule.ruleId}\``), `${rule.ruleId} is not in rules/README.md`)
    }
    assert.match(RULE_SET_VERSION, /^\d+\.\d+\.\d+$/)
  })

  it('has every text in English and Polish with the same keys and placeholders', () => {
    const places = (text) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).toSorted()
    assert.deepEqual(Object.keys(RULE_TEXTS.pl), Object.keys(RULE_TEXTS.en))
    for (const [ruleId, texts] of Object.entries(RULE_TEXTS.en)) {
      assert.ok(SKRIBLY_WCAG_RULES.some((r) => r.ruleId === ruleId))
      assert.deepEqual(Object.keys(RULE_TEXTS.pl[ruleId]), Object.keys(texts))
      for (const [key, text] of Object.entries(texts)) {
        const polish = RULE_TEXTS.pl[ruleId][key]
        assert.notEqual(polish, text, `${ruleId} ${key} is not translated`)
        assert.deepEqual(places(polish), places(text), `${ruleId} ${key}`)
      }
    }
  })

  it('keeps a page value that looks like a placeholder or a replacement pattern as it is', () => {
    const text = ruleText('skribly.focus-not-obscured', 'fails', { cover: '#a{cover}$&' })
    assert.ok(text.endsWith('#a{cover}$&.'), text)
  })

  it('answers in Polish on request and in English for a language it does not have', () => {
    const page = { targets: [], focusable: [], walk: [step('#quiet', { indicator: 'none' })] }
    const pl = runSkriblyWcagRules(page, { lang: 'pl' })
    const unknown = runSkriblyWcagRules(page, { lang: 'constructor' })
    assert.equal(pl.disclaimer, DISCLAIMERS.pl)
    assert.equal(pl.findings[0].title, RULE_TEXTS.pl['skribly.focus-appearance-visible'].title)
    assert.deepEqual(unknown, runSkriblyWcagRules(page))
    assert.equal(unknown.disclaimer, DISCLAIMERS.en)
  })
})

describe('target size', () => {
  it('passes a small control whose label is a target of 24 px, and asks about one at the browser size', () => {
    const wide = { selector: '#wide', rect: box(16, 0, 200, 32) }
    const small = { rect: box(0, 9, 13, 13) }
    const labelled = checkTargetSize([wide, { ...small, selector: '#labelled', labelRect: box(0, 0, 120, 32) }])
    const native = checkTargetSize([wide, { ...small, selector: '#native', native: true }])
    const styled = checkTargetSize([wide, { ...small, selector: '#styled' }])
    assert.deepEqual([selectors(labelled.findings), selectors(labelled.needsReview)], [[], []])
    assert.deepEqual([selectors(native.findings), selectors(native.needsReview)], [[], ['#native']])
    assert.deepEqual([selectors(styled.findings), selectors(styled.needsReview)], [['#styled'], []])
  })

  it('does not count what fixed content floats over as a neighbour', () => {
    const under = { selector: '#under', rect: box(18, 0, 200, 32) }
    const small = { selector: '#small', rect: box(0, 8, 16, 16) }
    assert.deepEqual(selectors(checkTargetSize([under, small]).findings), ['#small'])
    assert.deepEqual(selectors(checkTargetSize([under, { ...small, layer: '#banner' }]).findings), [])
  })

  it('reports nothing outside the audited part but still counts it as a neighbour', () => {
    const inside = { selector: '#inside', rect: box(0, 0, 12, 12) }
    const outside = { selector: '#outside', rect: box(20, 0, 12, 12), reported: false }
    assert.deepEqual(selectors(checkTargetSize([inside, outside]).findings), ['#inside'])
  })

  it('advises 44 px on a phone only, and never twice for one control', () => {
    const targets = [
      { selector: '#thirty', rect: box(0, 0, 120, 30) },
      { selector: '#large', rect: box(0, 100, 48, 48) },
      { selector: '#link', rect: box(0, 200, 60, 18), inline: true },
      { selector: '#labelled', rect: box(0, 300, 30, 30), labelRect: box(0, 300, 200, 48) },
      { selector: '#failing', rect: box(0, 400, 12, 12) },
      { selector: '#beside', rect: box(16, 390, 100, 44) }
    ]
    const phone = checkTouchTargets(targets, { viewport: { width: 390, height: 844 } })
    assert.deepEqual([phone.findings, selectors(phone.needsReview)], [[], ['#thirty']])
    assert.match(phone.needsReview[0].occurrences[0].failureSummary, /390 px wide.*level AAA/)
    assert.deepEqual(checkTouchTargets(targets, { viewport: { width: 1280, height: 800 } }).needsReview, [])
    assert.deepEqual(checkTouchTargets(targets).needsReview, [])
  })
})

describe('the focus walk', () => {
  it('fails a control behind solid fixed content and asks about see-through content', () => {
    const walk = [
      step('#seen'),
      step('#hidden', { obscured: { state: 'hidden', cover: '#banner' } }),
      step('#unclear', { obscured: { state: 'unclear', cover: '#glass' } }),
      step('#elsewhere', { obscured: { state: 'hidden', cover: '#banner' }, reported: false })
    ]
    const result = checkFocusObscured(walk)
    assert.deepEqual(
      [result.findings, result.needsReview].map((list) => selectors(list)),
      [['#hidden'], ['#unclear']]
    )
    assert.match(result.findings[0].occurrences[0].failureSummary, /covered by #banner/)
  })

  it('fails a control without a focus look, and asks about a text cursor or a focus from a pointer', () => {
    const quiet = { indicator: 'none' }
    const result = checkFocusVisible([
      step('#ring'),
      step('#quiet', quiet),
      step('#always', { ...quiet, outline: 'solid 2px rgb(0, 0, 0)' }),
      step('#field', { ...quiet, textField: true }),
      step('#pointer', { ...quiet, keyboardFocus: false }),
      step('#moved', { ...quiet, focus: 'moved' })
    ])
    assert.deepEqual(selectors(result.findings), ['#quiet', '#always'])
    assert.deepEqual(selectors(result.needsReview), ['#field', '#pointer'])
    assert.match(result.findings[0].occurrences[1].failureSummary, /its outline \(solid 2px/)
  })

  it('says once that the page had no focus instead of failing every control', () => {
    const walk = [step('#one', { indicator: 'none' }), step('#two', { indicator: 'none' })]
    const result = checkFocusVisible(walk, { pageFocused: false })
    assert.deepEqual([result.findings, selectors(result.needsReview)], [[], ['html']])
    assert.deepEqual(checkFocusVisible([], { pageFocused: false }).needsReview, [])
  })

  it('names the first control the page took the focus from, and how many there were', () => {
    const moved = { focus: 'moved', movedTo: '#dialog-close' }
    const [finding] = checkFocusMoves([
      step('#one', moved),
      step('#two', moved),
      step('#tab', { focus: 'roving', movedTo: '#tab-one' }),
      step('#gone', { focus: 'refused' })
    ])
    assert.deepEqual(selectors([finding]), ['#one'])
    assert.match(finding.occurrences[0].failureSummary, /moved it to #dialog-close .*: 2\)/)
    assert.deepEqual(checkFocusMoves([step('#tab', { focus: 'roving' })]), [])
  })

  it('keeps a tab stop outside the audited part as the place a jump starts from', () => {
    const outside = { selector: '#before', tabIndex: 2, landmark: 'main', rect: box(0, 900, 80, 32), reported: false }
    const inside = { selector: '#after', tabIndex: 0, landmark: 'main', rect: box(0, 10, 80, 32) }
    assert.deepEqual(selectors(checkFocusOrder([outside, inside])), ['#after'])
  })
})

describe('the collector and the fixtures', () => {
  it('carries nothing from its module, so its source can travel into a page', async () => {
    const alone = new Function(`return (${collectPage.toString()})`)()
    const page = await alone({}, emptyPage())
    assert.deepEqual(page.coverage, { targets: 0, tabStops: 0, walked: 0 })
    assert.deepEqual([page.targets, page.focusable, page.walk], [[], [], []])
    const result = await run(emptyPage(), { lang: 'pl' })
    assert.deepEqual([result.findings, result.needsReview], [[], []])
    assert.equal(result.version, RULE_SET_VERSION)
  })

  it('has an expected result for every fixture page, and names only selectors that are in it', () => {
    const expected = JSON.parse(readFileSync(path.join(RULES, 'fixtures', 'expected.json'), 'utf8'))
    const pages = readdirSync(path.join(RULES, 'fixtures')).filter((f) => f.endsWith('.html'))
    assert.deepEqual(Object.keys(expected).toSorted(), pages.toSorted())
    const covered = new Set()
    for (const [name, { viewport, findings, needsReview }] of Object.entries(expected)) {
      const html = readFileSync(path.join(RULES, 'fixtures', name), 'utf8')
      assert.ok(viewport.width > 0 && viewport.height > 0)
      for (const [ruleId, list] of [...Object.entries(findings), ...Object.entries(needsReview)]) {
        covered.add(ruleId)
        for (const selector of list)
          assert.ok(html.includes(`id="${selector.split('#').pop()}"`), `${name} ${selector}`)
      }
    }
    assert.deepEqual([...covered].toSorted(), SKRIBLY_WCAG_RULES.map((r) => r.ruleId).toSorted())
  })
})

describe('the shared rules in the report of axe.mjs', () => {
  const occurrence = (n) => ({ selector: `#n${n}`, snippet: '<a>', failureSummary: `why ${n}` })
  const finding = (ruleId, impact, count) => ({
    ruleId,
    impact,
    standardRefs: ['WCAG22:2.4.7'],
    title: 'Title',
    helpUrl: 'https://www.w3.org/',
    occurrences: Array.from({ length: count }, (_, i) => occurrence(i + 1))
  })

  it('prints the worst finding first, caps the lines and says how far the walk came', () => {
    const lines = formatShared({
      version: '1.0.0',
      coverage: { targets: 9, tabStops: 340, walked: 200 },
      findings: [finding('skribly.b', 'moderate', 1), finding('skribly.a', 'serious', 7)],
      needsReview: [finding('skribly.c', 'serious', 4)]
    }).split('\n')
    assert.equal(lines[0], 'Skribly rules 1.0.0: 8 findings, 4 to review, focus walked over 200 of 340 tab stops')
    assert.equal(lines[1], 'serious  skribly.a [2.4.7] Title (7 nodes)')
    assert.equal(lines[7], '    … 2 more')
    assert.equal(lines[8], 'moderate skribly.b [2.4.7] Title (1 node)')
    assert.equal(lines[10], 'review   skribly.c [2.4.7] Title (4 nodes)')
    assert.equal(lines.at(-1), '    … 1 more')
  })

  it('says that the rules did not run instead of reporting nothing', () => {
    assert.equal(formatShared({ error: 'page closed' }), 'Skribly rules: not run (page closed)')
  })
})
