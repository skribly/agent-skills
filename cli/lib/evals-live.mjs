/*
 * The live eval of `agent-skills eval --live --agent claude|codex|gemini --runs N`. It plans every trigger and
 * near-miss prompt with the skill installed, and every case twice, with the skill and as a baseline without it, then
 * sums the runs per skill: the pass rate of the prompts, the pass rate of the cases with and without the skill, and
 * the mean tokens and cost of a case run with and without it, whose difference is the token and cost delta. A cost the
 * agent does not print is estimated from its assumed list price and marked as estimated. The summary is written to
 * `<out>/<date>-<agent>.json` without overwriting an earlier file of the same day. The live eval costs money: it is
 * started only by a person who answered yes to the printed estimate, never by an agent, a schedule or CI, so it is
 * refused inside an agent's shell (the variables AGENT_SHELL_MARKERS that Claude Code, Codex and Gemini CLI set).
 */
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { agentPlan, EVAL_AGENTS } from './evals.mjs'

export const LIVE_AGENTS = Object.keys(EVAL_AGENTS)
export const AGENT_SHELL_MARKERS = ['CLAUDECODE', 'CODEX_SANDBOX', 'CODEX_SANDBOX_NETWORK_DISABLED', 'GEMINI_CLI']

export const agentShell = (env = process.env) => AGENT_SHELL_MARKERS.find((key) => env[key]) ?? null

export function livePlan(skills, { only = [], runs = 1 } = {}) {
  const items = agentPlan(skills, { only, runs })
  return [...items, ...items.filter((i) => i.kind === 'case').map((i) => ({ ...i, baseline: true }))]
}

const rate = (passed, total) => (total ? Math.round((passed / total) * 1000) / 1000 : null)
const round = (n, digits) => (n === null ? null : Math.round(n * 10 ** digits) / 10 ** digits)

function costOf(usage, price) {
  if (!usage) return null
  if (Number.isFinite(usage.usd)) return { usd: usage.usd, estimated: false }
  return { usd: (usage.input / 1e6) * price.input + (usage.output / 1e6) * price.output, estimated: true }
}

function mean(results, price) {
  const measured = results.filter((r) => r.usage)
  if (!measured.length) return { tokens: null, usd: null, estimated: false, measured: 0 }
  const costs = measured.map((r) => costOf(r.usage, price))
  return {
    tokens: Math.round(measured.reduce((n, r) => n + r.usage.input + r.usage.output, 0) / measured.length),
    usd: costs.reduce((n, c) => n + c.usd, 0) / measured.length,
    estimated: costs.some((c) => c.estimated),
    measured: measured.length
  }
}

const delta = (a, b) => (a === null || b === null ? null : a - b)

function localDay(d = new Date()) {
  const pad = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

export function summarize(results, { agent, runs = 1, date = localDay() } = {}) {
  const price = EVAL_AGENTS[agent].price
  const names = [...new Set(results.map((r) => r.skill))].sort()
  const skills = names.map((skill) => {
    const own = results.filter((r) => r.skill === skill)
    const prompts = own.filter((r) => r.kind === 'trigger')
    const withSkill = own.filter((r) => r.kind === 'case' && !r.baseline)
    const without = own.filter((r) => r.kind === 'case' && r.baseline)
    const a = mean(withSkill, price)
    const b = mean(without, price)
    const pass = (list) => ({ passed: list.filter((r) => r.ok).length, total: list.length })
    const p = pass(prompts)
    const w = pass(withSkill)
    const o = pass(without)
    return {
      skill,
      prompts: { ...p, rate: rate(p.passed, p.total) },
      cases: {
        withSkill: { ...w, rate: rate(w.passed, w.total) },
        withoutSkill: { ...o, rate: rate(o.passed, o.total) }
      },
      tokens: { withSkill: a.tokens, withoutSkill: b.tokens, delta: delta(a.tokens, b.tokens) },
      cost: {
        withSkill: round(a.usd, 4),
        withoutSkill: round(b.usd, 4),
        delta: round(delta(a.usd, b.usd), 4),
        estimated: a.estimated || b.estimated
      },
      failed: own
        .filter((r) => !r.ok && !r.baseline)
        .map((r) => ({
          kind: r.kind,
          prompt: r.prompt,
          ...(r.kind === 'trigger' ? { expected: r.expected } : { case: r.case })
        }))
    }
  })
  const counted = results.filter((r) => !r.baseline)
  const passed = counted.filter((r) => r.ok).length
  const deltas = (key) => skills.map((s) => s[key].delta).filter((d) => d !== null)
  const avg = (list) => (list.length ? list.reduce((n, d) => n + d, 0) / list.length : null)
  return {
    agent,
    date,
    runs,
    passRate: rate(passed, counted.length),
    passed,
    total: counted.length,
    tokenDelta: avg(deltas('tokens')) === null ? null : Math.round(avg(deltas('tokens'))),
    costDelta: round(avg(deltas('cost')), 4),
    skills
  }
}

export function resultsPath(dir, agent, date) {
  let file = path.join(dir, `${date}-${agent}.json`)
  for (let n = 2; existsSync(file); n++) file = path.join(dir, `${date}-${agent}-${n}.json`)
  return file
}

export function writeResults(dir, summary) {
  mkdirSync(dir, { recursive: true })
  const file = resultsPath(dir, summary.agent, summary.date)
  writeFileSync(file, `${JSON.stringify(summary, null, 2)}\n`)
  return file
}
