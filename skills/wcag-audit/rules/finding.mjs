/*
 * What every shared rule does with its result: one occurrence (selector, snippet of at most 500 characters, failure
 * line) and one finding in the AuditReportV1 shape. A node marked `reported: false` lies outside the audited part of
 * the page: it still counts as a neighbour or as the previous tab stop, and is never reported itself.
 */
import { ruleText } from './texts.mjs'

export const MAX_SNIPPET_LEN = 500

function snippetOf(node) {
  const raw = typeof node.snippet === 'string' && node.snippet.length > 0 ? node.snippet : `<${node.selector}>`
  return raw.slice(0, MAX_SNIPPET_LEN)
}

export const isReported = (node) => node.reported !== false

export function occurrence(rule, node, key, values, lang) {
  return {
    selector: node.selector,
    snippet: snippetOf(node),
    failureSummary: ruleText(rule.ruleId, key, values, lang)
  }
}

export function findingsOf(rule, occurrences, lang) {
  if (occurrences.length === 0) return []
  return [
    {
      ruleId: rule.ruleId,
      impact: rule.impact,
      standardRefs: [...rule.standardRefs],
      title: ruleText(rule.ruleId, 'title', {}, lang),
      helpUrl: rule.helpUrl,
      occurrences
    }
  ]
}
