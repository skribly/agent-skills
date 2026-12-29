/*
 * `agent-skills eval results`: what the live evals measured, per skill. It reads the results files a live run wrote
 * (`<date>-<agent>[-<n>].json`, cli/lib/evals-live.mjs), runs no agent and costs nothing. A run may cover one skill
 * only, so the newest result of every skill counts, per agent, with its own date, number of runs and version. A cost
 * that was estimated from a list price is marked with `~`; what was not measured is `-`, never 0. The files may come
 * from another person, so a file that does not have the shape is refused with its name and the reason, and only names,
 * dates and numbers reach the page. `formatResults` speaks the language of the person (cli/lang/<lang>/eval.json),
 * `resultsMarkdown` is the page to publish, always English.
 */
import { lstatSync, readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { LIVE_AGENTS } from './evals-live.mjs'
import { text } from './lang.mjs'
import { NAME_RE } from './skills.mjs'

export const RESULTS_DOC = '.docs/reference/eval-results.md'
export const RESULTS_DIR = 'evals/results'
export const PUBLISHED_DIR = '.docs/reference/evals'
const FILE = /^(\d{4}-\d{2}-\d{2})-([a-z]+)(?:-(\d{1,4}))?\.json$/
const LIMIT = 5 * 1024 * 1024
const VERSION = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.]{1,40})?$/

const isObject = (v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v)
const isCount = (v) => Number.isInteger(v) && v >= 0
const isNumber = (v) => v === null || Number.isFinite(v)

function skillProblem(s) {
  if (!isObject(s) || typeof s.skill !== 'string' || !NAME_RE.test(s.skill)) return 'a skill without a valid name'
  const passes = [s.prompts, s.cases?.withSkill, s.cases?.withoutSkill]
  if (!passes.every((p) => isObject(p) && isCount(p.passed) && isCount(p.total) && p.passed <= p.total))
    return `${s.skill}: prompts and cases need "passed" and "total"`
  if (!isObject(s.tokens) || !isNumber(s.tokens.delta)) return `${s.skill}: tokens need a "delta"`
  if (!isObject(s.cost) || !isNumber(s.cost.delta)) return `${s.skill}: cost needs a "delta"`
  return null
}

export function resultsProblem(data, name) {
  const [, date, agent] = name.match(FILE)
  if (!isObject(data)) return 'not a JSON object'
  if (!LIVE_AGENTS.includes(data.agent) || data.agent !== agent) return `"agent" must be ${agent}, as in the file name`
  if (data.date !== date) return `"date" must be ${date}, as in the file name`
  if (!isCount(data.runs) || data.runs < 1) return '"runs" must be a whole number from 1'
  if (data.version !== undefined && !VERSION.test(String(data.version))) return '"version" must be like 1.2.3'
  if (!Array.isArray(data.skills)) return '"skills" must be a list'
  return data.skills.map(skillProblem).find(Boolean) ?? null
}

export function readResults(dir, say = text('en')) {
  let names = []
  try {
    names = readdirSync(dir)
  } catch {}
  return names
    .filter((name) => FILE.test(name))
    .map((name) => {
      const file = path.join(dir, name)
      const refuse = (reason) => new Error(say('eval.resultsBad', { file, reason }))
      const stat = lstatSync(file)
      if (!stat.isFile() || stat.size > LIMIT) throw refuse('not a plain file of at most 5 MB')
      let data
      try {
        data = JSON.parse(readFileSync(file, 'utf8'))
      } catch {
        throw refuse('not valid JSON')
      }
      const problem = resultsProblem(data, name)
      if (problem) throw refuse(problem)
      return { ...data, order: `${data.date} ${(name.match(FILE)[3] ?? '1').padStart(4, '0')}` }
    })
    .sort((a, b) => a.order.localeCompare(b.order))
}

export function newestPerSkill(results) {
  const found = new Map()
  for (const { agent, date, runs, version, skills } of results)
    for (const s of skills)
      found.set(`${agent} ${s.skill}`, {
        agent,
        skill: s.skill,
        date,
        runs,
        version: version ?? null,
        prompts: { passed: s.prompts.passed, total: s.prompts.total },
        withSkill: { passed: s.cases.withSkill.passed, total: s.cases.withSkill.total },
        withoutSkill: { passed: s.cases.withoutSkill.passed, total: s.cases.withoutSkill.total },
        tokenDelta: s.tokens.delta,
        costDelta: s.cost.delta,
        costEstimated: s.cost.estimated === true
      })
  return [...found.values()].sort((a, b) => a.agent.localeCompare(b.agent) || a.skill.localeCompare(b.skill))
}

const sum = (rows, pick) => rows.reduce((n, r) => n + pick(r), 0)
const mean = (list) => (list.length ? sum(list, (n) => n) / list.length : null)

export function agentTotals(rows) {
  return LIVE_AGENTS.filter((agent) => rows.some((r) => r.agent === agent)).map((agent) => {
    const own = rows.filter((r) => r.agent === agent)
    const passed = sum(own, (r) => r.prompts.passed + r.withSkill.passed)
    const total = sum(own, (r) => r.prompts.total + r.withSkill.total)
    return {
      agent,
      rows: own,
      passed,
      total,
      passRate: total ? Math.round((passed / total) * 1000) / 10 : null,
      tokenDelta: mean(own.map((r) => r.tokenDelta).filter((n) => n !== null)),
      costDelta: mean(own.map((r) => r.costDelta).filter((n) => n !== null)),
      costEstimated: own.some((r) => r.costEstimated)
    }
  })
}

const pass = ({ passed, total }) => (total ? `${passed}/${total}` : '-')
const signed = (n, digits = 0) => (n === null ? '-' : `${n > 0 ? '+' : ''}${(n || 0).toFixed(digits)}`)
const cost = (r) => (r.costDelta === null ? '-' : `${r.costEstimated ? '~' : ''}${signed(r.costDelta, 4)}`)
const percent = (n) => (n === null ? '-' : `${n}%`)
const cells = (r) => [
  r.skill,
  pass(r.prompts),
  pass(r.withSkill),
  pass(r.withoutSkill),
  signed(r.tokenDelta),
  cost(r),
  String(r.runs),
  r.version ?? '-',
  r.date
]
const missing = (rows, names) => names.filter((name) => !rows.some((r) => r.skill === name))

export function formatResults(rows, { dir, names = [] }, say = text('en')) {
  if (!rows.length) return say('eval.resultsNone', { dir })
  const head = ['Skill', 'Prompts', 'With', 'Without', 'Tokens', 'Cost', 'Runs', 'Version', 'Date'].map((key) =>
    say(`eval.results${key}`)
  )
  const out = []
  for (const t of agentTotals(rows)) {
    const table = [head, ...t.rows.map(cells)]
    const widths = head.map((_, i) => Math.max(...table.map((line) => line[i].length)))
    const values = { agent: t.agent, passed: t.passed, total: t.total, rate: percent(t.passRate) }
    out.push(say('eval.resultsAgent', { ...values, tokens: signed(t.tokenDelta), cost: cost(t) }))
    for (const line of table)
      out.push(`  ${line.map((v, i) => (i ? v.padStart(widths[i]) : v.padEnd(widths[i]))).join('  ')}`)
    out.push('')
  }
  out.push(say('eval.resultsNote'))
  const left = missing(rows, names)
  if (left.length) out.push(say('eval.resultsMissing', { count: left.length, total: names.length }))
  return out.join('\n')
}

export function resultsMarkdown(rows, { names = [] } = {}) {
  const left = missing(rows, names)
  const lines = [
    '# Live eval results',
    '',
    'Generated by `agent-skills eval results --markdown` from the results files of live runs; never edited by hand. How a run',
    'works and what it costs: [how-to/evals.md](../how-to/evals.md).',
    '',
    '- **Prompts**: prompts that must and must not trigger the skill, passed of all.',
    '- **With** and **Without**: test cases passed with the skill installed, and by the same agent without it.',
    '- **Tokens** and **Cost**: the mean of a case run with the skill minus the mean without it; `~` marks a cost estimated',
    '  from a list price, `-` something that was not measured.',
    '- Every row is the newest run of that skill, so the dates and versions can differ.'
  ]
  for (const t of agentTotals(rows)) {
    lines.push(
      '',
      `## ${t.agent}`,
      '',
      `${t.rows.length} skills, ${t.passed} of ${t.total} prompts and cases passed (${percent(t.passRate)}); mean difference per case: ${signed(t.tokenDelta)} tokens, ${cost(t)} USD.`,
      '',
      '| Skill | Prompts | With | Without | Tokens | Cost (USD) | Runs | Version | Date |',
      '| --- | --- | --- | --- | --- | --- | --- | --- | --- |',
      ...t.rows.map((r) => `| ${cells(r).join(' | ')} |`)
    )
  }
  if (left.length) lines.push('', `Not measured yet (${left.length} of ${names.length}): ${left.join(', ')}.`)
  return `${lines.join('\n')}\n`
}
