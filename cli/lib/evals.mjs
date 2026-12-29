/*
 * Trigger evals and the runner behind `agent-skills eval`. Each skill keeps evals/evals.json in the agentskills.io
 * shape (skill_name, evals with prompt, expected_output, assertions, files) plus trigger_queries (should_trigger,
 * should_not_trigger) and optional checks. The static mode is deterministic and free: a lexical router ranks the
 * name and description of every skill, with the quoted trigger phrases of its "Use for" clause, against each prompt;
 * a should_trigger prompt passes when the skill ranks first, a should_not_trigger prompt when it does not; checks
 * test that a file of the skill exists and that a node script of the skill exits and prints as expected, run in an
 * empty temporary folder with a temporary HOME. A run check is refused unless it is node followed by a relative
 * script path whose real path lies inside the skill folder, with no node option and no placeholder other than
 * {skill} and {workspace}; run checks of skills outside this repository run only with allowChecks. The agent mode
 * runs a real agent only after it printed an estimated cost and the person answered yes; any other answer, or none,
 * runs nothing. Each agent run keeps the tokens (and the cost, when the agent prints it) read from its JSON output
 * (usageParsers); a baseline item runs the same case in a workspace without the skill (evals-live.mjs). Before the first copy it refuses a skill whose name is not a plain folder name equal to its folder,
 * a prompt that starts with "-" (the agent would read it as an option) and a case file that is not a relative path
 * whose real path lies inside the skill folder; every workspace path must stay inside the temporary root, symbolic
 * links of a skill are not copied, and a check script runs from the original skill folder, never from the copy the
 * agent could change. Also validates the evals files and the descriptions for manifest --check.
 */
import { spawnSync } from 'node:child_process'
import {
  cpSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync
} from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createInterface } from 'node:readline'
import { fail, text } from './lang.mjs'

export const EVAL_FILE = 'evals/evals.json'
export const EVAL_LIMITS = {
  listing: 1536,
  useCase: 40,
  shouldTrigger: 4,
  shouldNotTrigger: 4,
  outputPattern: 200,
  outputScanned: 65536
}

export function outputPatternProblem(pattern) {
  if (typeof pattern !== 'string') return 'output must be a string'
  if (pattern.length > EVAL_LIMITS.outputPattern)
    return `output is longer than ${EVAL_LIMITS.outputPattern} characters; match a short distinctive line`
  try {
    new RegExp(pattern)
  } catch {
    return 'output is not a valid regular expression'
  }
  if (/\((?:[^()\\]|\\.)*[+*}]\)\??[+*{]/.test(pattern) || /\\\d/.test(pattern))
    return 'output nests a quantifier in a quantified group or uses a backreference, which can hang the match'
  return null
}

export const ROUTER = { minScore: 4, k1: 1.2, b: 0.75, explicit: 100, exclusion: 2, minTerms: 2 }

const STOP = new Set(
  `a an and are as at be been but by can could do does done for from get got has have here how i if in into is it
  its just let lets me my of on or our out please so some than that the their them then there these this those to up
  us was we were what when where which while who why will with would you your also any all not no only via per it's
  i'm can't don't`.split(/\s+/)
)

const stem = (word) => {
  if (word.length <= 3 || /\d/.test(word)) return word
  let s = word
  if (s.endsWith('ies') && s.length > 4) s = `${s.slice(0, -3)}y`
  else if (s.endsWith('s') && !s.endsWith('ss')) s = s.slice(0, -1)
  if (s.endsWith('ing') && s.length > 5) s = s.slice(0, -3)
  else if (s.endsWith('ed') && s.length > 4) s = s.slice(0, -2)
  if (/([b-df-hj-km-np-rtv-y])\1$/.test(s)) s = s.slice(0, -1)
  if (s.endsWith('e') && s.length > 3) s = s.slice(0, -1)
  return s
}

export function terms(text) {
  return String(text)
    .toLowerCase()
    .replace(/[’']/g, '')
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length > 1 && !STOP.has(t))
    .map(stem)
}

export function explicitNames(text) {
  const names = new Set()
  for (const m of String(text).matchAll(/(?:^|[\s("'`])[/$]([a-z0-9]+(?:-[a-z0-9]+)*)(?=$|[\s.,:;!?)"'`])/gi))
    names.add(m[1].toLowerCase())
  return names
}

const NOT_FOR = /\bNot for\b([^.]*)\.?/g

const phraseList = (clause) => {
  const quoted = [...clause.matchAll(/"([^"]+)"/g)].map((m) => m[1])
  const items = quoted.length ? quoted : clause.split(/,|;|\bor\b/)
  const phrases = []
  for (const text of items) {
    if (/^[/$]/.test(text.trim())) continue
    const words = terms(text).filter((t) => !/\d/.test(t))
    if (words.length) phrases.push({ text: text.trim(), terms: [...new Set(words)] })
  }
  return phrases
}

export function splitDescription(description) {
  const text = String(description)
  const negative = [...text.matchAll(NOT_FOR)].map((m) => m[1]).join(', ')
  const positive = text.replace(NOT_FOR, ' ')
  return { positive, negative }
}

export function triggerPhrases(description) {
  return phraseList(splitDescription(description).positive.split(/\bUse (?:for|when)\b/)[1] || '')
}

export function exclusionPhrases(description) {
  return phraseList(splitDescription(description).negative)
}

export function buildRouter(skills) {
  const docs = skills.map((s) => {
    const list = terms(`${s.name.replace(/-/g, ' ')} ${splitDescription(s.description).positive}`)
    const tf = new Map()
    for (const t of list) tf.set(t, (tf.get(t) || 0) + 1)
    return {
      name: s.name,
      tf,
      length: list.length,
      phrases: triggerPhrases(s.description),
      exclusions: exclusionPhrases(s.description)
    }
  })
  const df = new Map()
  for (const d of docs) for (const t of d.tf.keys()) df.set(t, (df.get(t) || 0) + 1)
  const avg = docs.reduce((n, d) => n + d.length, 0) / Math.max(docs.length, 1)
  const idf = (t) => Math.log(1 + (docs.length - (df.get(t) || 0) + 0.5) / ((df.get(t) || 0) + 0.5))
  const score = (doc, query, explicit) => {
    let total = explicit.has(doc.name) ? ROUTER.explicit : 0
    let hits = 0
    for (const t of query) {
      const f = doc.tf.get(t)
      if (!f) continue
      hits += 1
      total += (idf(t) * f * (ROUTER.k1 + 1)) / (f + ROUTER.k1 * (1 - ROUTER.b + (ROUTER.b * doc.length) / avg))
    }
    const matched = []
    for (const p of doc.phrases)
      if (p.terms.every((t) => query.has(t))) {
        total += p.terms.reduce((n, t) => n + idf(t), 0)
        matched.push(p.text)
      }
    const excluded = []
    for (const p of doc.exclusions)
      if (p.terms.every((t) => query.has(t))) {
        total -= ROUTER.exclusion * p.terms.reduce((n, t) => n + idf(t), 0)
        excluded.push(p.text)
      }
    if (explicit.has(doc.name)) total = Math.max(total, ROUTER.explicit)
    const strong = explicit.has(doc.name) || matched.length > 0 || hits >= ROUTER.minTerms
    return { name: doc.name, score: Math.round(total * 100) / 100, strong, phrases: matched, excluded }
  }
  return {
    rank(prompt) {
      const query = new Set(terms(prompt))
      const explicit = explicitNames(prompt)
      return docs
        .map((d) => score(d, query, explicit))
        .sort((a, b) => b.score - a.score || a.name.localeCompare(b.name))
    }
  }
}

export function routes(ranking, name) {
  const top = ranking[0]
  const own = ranking.find((r) => r.name === name)
  return Boolean(own && top && own.strong && own.score >= ROUTER.minScore && own.score >= top.score)
}

export function descriptionProblems(skill) {
  const where = `skills/${skill.dirName || skill.name}`
  const d = typeof skill.description === 'string' ? skill.description : ''
  if (!d.trim()) return []
  const errors = []
  const listing = `${skill.name}: ${d}`
  if (listing.length > EVAL_LIMITS.listing)
    errors.push(
      `${where}: the listing entry (name and description) is ${listing.length} chars, over the ${EVAL_LIMITS.listing} that agents keep`
    )
  if (/^\s*(?:(?:this|the|a) skill\b|skill (?:that|which|to|for)\b|use (?:this|it|for|when)\b)/i.test(d))
    errors.push(`${where}: description must open with the use case (what the skill does), not "${d.slice(0, 20)}..."`)
  const clause = d.search(/\bUse (?:for|when)\b/)
  if (clause < 0) errors.push(`${where}: description has no "Use for" or "Use when" clause with trigger phrases`)
  else if (clause < EVAL_LIMITS.useCase)
    errors.push(`${where}: description must state the use case before its "Use for" or "Use when" clause`)
  return errors
}

const isText = (v) => typeof v === 'string' && v.trim().length > 0

const PLACEHOLDERS = new Set(['{skill}', '{workspace}'])

const unsafeRelative = (p) =>
  !isText(p) || path.isAbsolute(p) || /^[\\/]|^[a-z]:/i.test(p) || p.split(/[\\/]/).includes('..') || /[{}]/.test(p)

export function runRefusal(run) {
  if (!Array.isArray(run) || run.length < 2 || !run.every((a) => typeof a === 'string'))
    return 'run must be ["node", "<script inside the skill>", ...arguments]'
  if (run[0] !== 'node') return 'run must start with node'
  const script = run[1].replace(/^\{skill\}[\\/]/, '')
  if (script.startsWith('-')) return `node options are not allowed, the script must come first (got "${run[1]}")`
  if (unsafeRelative(script)) return `the script "${run[1]}" must be a relative path inside the skill folder`
  for (const arg of run.slice(2))
    for (const m of arg.match(/\{[^}]*\}/g) || [])
      if (!PLACEHOLDERS.has(m)) return `unknown placeholder ${m} (only {skill} and {workspace})`
  return null
}

export function isInside(root, target) {
  try {
    const base = realpathSync(root)
    const real = realpathSync(target)
    return real === base || real.startsWith(`${base}${path.sep}`)
  } catch {
    return false
  }
}

const insideFile = (root, rel) => {
  const full = path.resolve(root, rel)
  try {
    return isInside(root, full) && statSync(full).isFile() ? realpathSync(full) : null
  } catch {
    return null
  }
}

export const SKILL_NAME = /^[a-z0-9][a-z0-9-]*$/

export function skillNameProblem(skill) {
  const folder = path.basename(skill.dir)
  if (typeof skill.name !== 'string' || !SKILL_NAME.test(skill.name))
    return `skills/${folder}: name "${skill.name}" must match ${SKILL_NAME.source}`
  if (skill.name !== folder) return `skills/${folder}: name "${skill.name}" must equal its folder name`
  return null
}

export function caseFileProblem(skillDir, file) {
  if (unsafeRelative(file)) return `files entry "${file}" must be a relative path inside the skill folder`
  if (!insideFile(skillDir, file)) return `files entry "${file}" is missing or leaves the skill folder`
  return null
}

const optionLike = (prompt) => typeof prompt === 'string' && prompt.trimStart().startsWith('-')

const within = (root, target) => {
  const base = path.resolve(root)
  const full = path.resolve(target)
  return full.startsWith(`${base}${path.sep}`)
}

function checkProblems(checks, where) {
  const errors = []
  if (checks === undefined) return errors
  if (!Array.isArray(checks)) return [`${where}: checks must be an array`]
  checks.forEach((c, i) => {
    const at = `${where}: checks[${i}]`
    if (!c || typeof c !== 'object') return errors.push(`${at} must be an object`)
    const kinds = ['file', 'run'].filter((k) => k in c)
    if (kinds.length !== 1) return errors.push(`${at} needs exactly one of file or run`)
    if ('file' in c && unsafeRelative(c.file)) errors.push(`${at}: file must be a relative path inside the folder`)
    if ('run' in c) {
      const refusal = runRefusal(c.run)
      if (refusal) errors.push(`${at}: ${refusal}`)
      if ('exit' in c && !Number.isInteger(c.exit)) errors.push(`${at}: exit must be an integer`)
      if ('input' in c && typeof c.input !== 'string') errors.push(`${at}: input must be a string`)
    }
    if ('output' in c) {
      const problem = outputPatternProblem(c.output)
      if (problem) errors.push(`${at}: ${problem}`)
    }
  })
  return errors
}

export function readEvals(dir) {
  const file = path.join(dir, EVAL_FILE)
  if (!existsSync(file)) return null
  return JSON.parse(readFileSync(file, 'utf8'))
}

export function evalFileProblems(skill) {
  const where = `skills/${skill.dirName || skill.name}/${EVAL_FILE}`
  let data
  try {
    data = readEvals(skill.dir)
  } catch (error) {
    return [`${where}: not valid JSON (${error.message})`]
  }
  if (!data) return [`${where} is missing: prompts that must and must not trigger the skill (.docs/reference/evals.md)`]
  const errors = []
  if (data.skill_name !== skill.name) errors.push(`${where}: skill_name must be "${skill.name}"`)
  if (!Array.isArray(data.evals)) errors.push(`${where}: evals must be an array`)
  else {
    const ids = new Set()
    data.evals.forEach((e, i) => {
      const at = `${where}: evals[${i}]`
      if (!Number.isInteger(e?.id) || ids.has(e.id)) errors.push(`${at}: id must be a unique integer`)
      ids.add(e?.id)
      if (!isText(e?.prompt)) errors.push(`${at}: prompt missing`)
      else if (optionLike(e.prompt))
        errors.push(`${at}: prompt must not start with "-" (an agent reads it as an option)`)
      if (!isText(e?.expected_output)) errors.push(`${at}: expected_output missing`)
      for (const key of ['assertions', 'files'])
        if (key in (e || {}) && !(Array.isArray(e[key]) && e[key].every(isText)))
          errors.push(`${at}: ${key} must be an array of strings`)
      if (Array.isArray(e?.files))
        for (const f of e.files) {
          const problem = caseFileProblem(skill.dir, f)
          if (problem) errors.push(`${at}: ${problem}`)
        }
      errors.push(...checkProblems(e?.checks, at))
    })
  }
  const q = data.trigger_queries || {}
  for (const [key, min] of [
    ['should_trigger', EVAL_LIMITS.shouldTrigger],
    ['should_not_trigger', EVAL_LIMITS.shouldNotTrigger]
  ]) {
    const list = q[key]
    if (!Array.isArray(list) || !list.every(isText)) errors.push(`${where}: trigger_queries.${key} must list prompts`)
    else if (new Set(list).size < min) errors.push(`${where}: trigger_queries.${key} needs at least ${min} prompts`)
    else if (list.some(optionLike))
      errors.push(`${where}: trigger_queries.${key}: a prompt must not start with "-" (an agent reads it as an option)`)
  }
  if (Array.isArray(q.should_trigger) && Array.isArray(q.should_not_trigger)) {
    const both = q.should_trigger.filter((p) => q.should_not_trigger.includes(p))
    if (both.length) errors.push(`${where}: a prompt is in both lists: "${both[0]}"`)
  }
  errors.push(...checkProblems(data.checks, where))
  return errors
}

const scratchEnv = (dir) => ({ PATH: process.env.PATH || '', HOME: dir, USERPROFILE: dir, TMPDIR: dir, LANG: 'C' })

export function runCheck(check, { base, skillDir, scriptDir = skillDir, workspace, allowRun = true }) {
  if ('file' in check) {
    const label = `file ${check.file}`
    if (unsafeRelative(check.file)) return { ok: false, label, detail: 'refused: the path must stay inside the folder' }
    const ok = existsSync(path.join(base, check.file)) && isInside(base, path.join(base, check.file))
    return { ok, label, detail: ok ? '' : 'missing' }
  }
  const label = `run ${Array.isArray(check.run) ? check.run.join(' ').replaceAll('{skill}/', '') : '?'}`
  const refusal = runRefusal(check.run) || ('output' in check ? outputPatternProblem(check.output) : null)
  if (refusal) return { ok: false, label, detail: `refused: ${refusal}` }
  if (!allowRun)
    return { ok: true, skipped: true, label, detail: 'skipped: the skill is outside this repository (--allow-checks)' }
  const script = insideFile(scriptDir, check.run[1].replace(/^\{skill\}[\\/]/, ''))
  if (!script) return { ok: false, label, detail: `refused: ${check.run[1]} is not a file inside the skill folder` }
  const scratch = workspace || mkdtempSync(path.join(os.tmpdir(), 'agent-skills-eval-'))
  const rest = check.run.slice(2).map((a) => a.replaceAll('{skill}', skillDir).replaceAll('{workspace}', scratch))
  const result = spawnSync(process.execPath, [script, ...rest], {
    cwd: scratch,
    env: scratchEnv(scratch),
    encoding: 'utf8',
    input: check.input ?? '',
    timeout: 30000
  })
  if (!workspace) rmSync(scratch, { recursive: true, force: true })
  const output = `${result.stdout || ''}${result.stderr || ''}`.slice(0, EVAL_LIMITS.outputScanned)
  const exit = check.exit ?? 0
  if (result.error) return { ok: false, label, detail: result.error.message }
  if (result.status !== exit) return { ok: false, label, detail: `exit ${result.status}, expected ${exit}` }
  if (check.output && !new RegExp(check.output, 'i').test(output))
    return { ok: false, label, detail: `output does not match /${check.output}/` }
  return { ok: true, label, detail: '' }
}

export function staticEval(skills, { only = [], trustedRoot = null, allowChecks = false } = {}) {
  const router = buildRouter(skills)
  const chosen = only.length ? skills.filter((s) => only.includes(s.name)) : skills
  const unknown = only.filter((n) => !skills.some((s) => s.name === n))
  if (unknown.length) throw fail('error.skillUnknown', { names: unknown.join(', ') })
  return chosen.map((skill) => {
    const problems = [...descriptionProblems(skill), ...evalFileProblems(skill)]
    let data = null
    try {
      data = readEvals(skill.dir)
    } catch {}
    const prompts = []
    for (const [key, expected] of [
      ['should_trigger', true],
      ['should_not_trigger', false]
    ])
      for (const prompt of data?.trigger_queries?.[key] || []) {
        const ranking = router.rank(prompt)
        const own = ranking.find((r) => r.name === skill.name)
        const got = routes(ranking, skill.name)
        prompts.push({ prompt, expected, ok: got === expected, top: ranking[0], own })
      }
    const allowRun = allowChecks || (trustedRoot !== null && isInside(trustedRoot, skill.dir))
    const checks = (data?.checks || []).map((c) => runCheck(c, { base: skill.dir, skillDir: skill.dir, allowRun }))
    const ok = !problems.length && prompts.every((p) => p.ok) && checks.every((c) => c.ok)
    return { name: skill.name, ok, problems, prompts, checks }
  })
}

const quote = (text, n = 70) => (text.length > n ? `"${text.slice(0, n - 3)}..."` : `"${text}"`)

export function formatStatic(results, { verbose = false } = {}, t = text('en')) {
  const lines = []
  const width = Math.max(...results.map((r) => r.name.length), 4)
  for (const r of results) {
    const passed = r.prompts.filter((p) => p.ok).length
    const checks = r.checks.filter((c) => c.ok && !c.skipped).length
    const skipped = r.checks.filter((c) => c.skipped).length
    lines.push(
      t('eval.row', {
        status: t(r.ok ? 'eval.statusOk' : 'eval.statusFail'),
        name: r.name.padEnd(width),
        passed,
        prompts: r.prompts.length,
        checks,
        total: r.checks.length,
        skipped: skipped ? t('eval.rowSkipped', { count: skipped }) : ''
      })
    )
    for (const p of r.problems) lines.push(`       ${p}`)
    for (const p of r.prompts)
      if (!p.ok || verbose) {
        const verdict = t(p.expected ? 'eval.mustTrigger' : 'eval.mustNotTrigger')
        const why = p.top
          ? t('eval.routed', { top: p.top.name, score: p.top.score, name: r.name, own: p.own?.score ?? 0 })
          : t('eval.noRoute')
        lines.push(`       ${t(p.ok ? 'eval.pass' : 'eval.fail')} ${verdict} ${quote(p.prompt)}: ${why}`)
      }
    for (const c of r.checks)
      if (!c.ok || c.skipped || verbose)
        lines.push(`       ${t(c.skipped ? 'eval.skip' : c.ok ? 'eval.pass' : 'eval.fail')} ${c.label} ${c.detail}`)
  }
  const prompts = results.flatMap((r) => r.prompts)
  const checks = results.flatMap((r) => r.checks)
  const failed = results.filter((r) => !r.ok).length
  const skipped = checks.filter((c) => c.skipped).length
  lines.push(
    t('eval.summary', {
      skills: results.length,
      failed,
      passed: prompts.filter((p) => p.ok).length,
      prompts: prompts.length,
      checks: checks.filter((c) => c.ok && !c.skipped).length,
      total: checks.length,
      skipped: skipped ? t('eval.summarySkipped', { count: skipped }) : ''
    })
  )
  return lines.join('\n')
}

const walk = (value, visit) => {
  if (!value || typeof value !== 'object') return false
  if (visit(value)) return true
  return Object.values(value).some((v) => walk(v, visit))
}

const jsonLines = (text) =>
  String(text)
    .split('\n')
    .map((l) => {
      try {
        return JSON.parse(l)
      } catch {
        return null
      }
    })
    .filter(Boolean)

const lastResult = (out) =>
  jsonLines(out)
    .filter((e) => e.type === 'result')
    .pop()

const count = (n) => (Number.isFinite(n) ? n : 0)

export const usageParsers = {
  claude: (out) => {
    const r = lastResult(out)
    if (!r?.usage) return null
    const u = r.usage
    return {
      input: count(u.input_tokens) + count(u.cache_creation_input_tokens) + count(u.cache_read_input_tokens),
      output: count(u.output_tokens),
      usd: Number.isFinite(r.total_cost_usd) ? r.total_cost_usd : null
    }
  },
  codex: (out) => {
    const turns = jsonLines(out).filter((e) => e.type === 'turn.completed' && e.usage)
    if (!turns.length) return null
    return {
      input: turns.reduce((n, e) => n + count(e.usage.input_tokens), 0),
      output: turns.reduce((n, e) => n + count(e.usage.output_tokens), 0),
      usd: null
    }
  },
  gemini: (out) => {
    const stats = lastResult(out)?.stats
    if (!stats) return null
    return { input: count(stats.input_tokens), output: count(stats.output_tokens), usd: null }
  }
}

export const EVAL_AGENTS = {
  claude: {
    bin: 'claude',
    skillsDir: '.claude/skills',
    args: (prompt) => ['-p', prompt, '--output-format', 'stream-json', '--verbose'],
    invoked: (out, name) =>
      jsonLines(out).some((event) =>
        walk(event, (v) => v.name === 'Skill' && String(v.input?.skill).split(':').pop() === name)
      ) || String(out).includes(`skills/${name}/SKILL.md`),
    usage: usageParsers.claude,
    price: { input: 3, output: 15 },
    overhead: 20000
  },
  codex: {
    bin: 'codex',
    skillsDir: '.agents/skills',
    args: (prompt) => ['exec', '--json', '--skip-git-repo-check', prompt],
    invoked: (out, name) => String(out).includes(`skills/${name}/SKILL.md`),
    usage: usageParsers.codex,
    price: { input: 1.25, output: 10 },
    overhead: 15000
  },
  gemini: {
    bin: 'gemini',
    skillsDir: '.gemini/skills',
    args: (prompt) => ['-p', prompt, '--output-format', 'stream-json'],
    invoked: (out, name) =>
      jsonLines(out).some((event) =>
        walk(event, (v) => v.tool_name === 'activate_skill' && v.parameters?.name === name)
      ) || String(out).includes(`skills/${name}/SKILL.md`),
    usage: usageParsers.gemini,
    price: { input: 1.25, output: 10 },
    overhead: 15000
  }
}

export function agentPlan(skills, { only = [], runs = 1 } = {}) {
  const chosen = only.length ? skills.filter((s) => only.includes(s.name)) : skills
  const listing = Math.ceil(skills.reduce((n, s) => n + s.name.length + s.description.length + 4, 0) / 4)
  const items = []
  for (const skill of chosen) {
    const data = readEvals(skill.dir)
    if (!data) continue
    const body = Math.ceil(readFileSync(skill.file, 'utf8').length / 4)
    for (const [key, expected] of [
      ['should_trigger', true],
      ['should_not_trigger', false]
    ])
      for (const prompt of data.trigger_queries?.[key] || [])
        for (let i = 0; i < runs; i++)
          items.push({
            kind: 'trigger',
            skill,
            prompt,
            expected,
            input: listing + body + prompt.length / 4,
            output: 500
          })
    for (const c of data.evals || [])
      for (let i = 0; i < runs; i++)
        items.push({ kind: 'case', skill, case: c, prompt: c.prompt, input: 3 * body + 40000, output: 4000 })
  }
  return items
}

export function estimate(items, agent) {
  const spec = EVAL_AGENTS[agent]
  const input = Math.round(items.reduce((n, i) => n + i.input + spec.overhead, 0))
  const output = items.reduce((n, i) => n + i.output, 0)
  const usd = (input / 1e6) * spec.price.input + (output / 1e6) * spec.price.output
  return { runs: items.length, input, output, usd: Math.ceil(usd * 100) / 100, price: spec.price }
}

export function confirm(question, { input = process.stdin, output = process.stdout } = {}) {
  return new Promise((resolve) => {
    const rl = createInterface({ input, output, terminal: false })
    let answered = false
    output.write(question)
    rl.once('line', (line) => {
      answered = true
      rl.close()
      resolve(/^\s*(y|yes)\s*$/i.test(line))
    })
    rl.once('close', () => {
      if (!answered) resolve(false)
    })
  })
}

export function agentRefusal(items) {
  for (const item of items) {
    const name = skillNameProblem(item.skill)
    if (name) return name
    if (!isText(item.prompt) || optionLike(item.prompt))
      return `${item.skill.name}: the prompt ${quote(String(item.prompt), 40)} must not start with "-"`
    for (const f of item.case?.files || []) {
      const problem = caseFileProblem(item.skill.dir, f)
      if (problem) return `${item.skill.name}: ${problem}`
    }
  }
  return null
}

const noLinks = (src) => !lstatSync(src).isSymbolicLink()

export function runAgentEvals(
  items,
  agent,
  { log = () => {}, trustedRoot = null, allowChecks = false, keep = false } = {}
) {
  const spec = EVAL_AGENTS[agent]
  const refusal = agentRefusal(items)
  if (refusal) throw new Error(`${refusal}; nothing ran`)
  const probe = spawnSync(spec.bin, ['--version'], { encoding: 'utf8' })
  if (probe.error) throw new Error(`${spec.bin} is not on PATH; nothing ran`)
  const root = mkdtempSync(path.join(os.tmpdir(), `agent-skills-eval-${agent}-`))
  try {
    return { root: keep ? root : null, results: runItems(items, spec, root, { log, trustedRoot, allowChecks, keep }) }
  } finally {
    if (!keep) rmSync(root, { recursive: true, force: true })
  }
}

function runItems(items, spec, root, { log, trustedRoot, allowChecks, keep }) {
  const where = (workspace) => (keep ? { workspace } : {})
  return items.map((item, i) => {
    const workspace = path.join(root, `${item.skill.name}-${i + 1}`)
    const copy = path.join(workspace, spec.skillsDir, item.skill.name)
    const files = (item.case?.files || []).map((f) => [
      insideFile(item.skill.dir, f),
      path.join(workspace, path.basename(f))
    ])
    for (const target of [workspace, copy, ...files.map(([, to]) => to)])
      if (!within(root, target)) throw new Error(`${target} leaves ${root}; nothing more ran`)
    mkdirSync(workspace, { recursive: true })
    if (!item.baseline) cpSync(item.skill.dir, copy, { recursive: true, filter: noLinks })
    for (const [from, to] of files) {
      if (!from) throw new Error(`${item.skill.name}: a case file left the skill folder; nothing more ran`)
      cpSync(from, to)
    }
    log(`run ${i + 1}/${items.length} ${item.skill.name}: ${quote(item.prompt, 60)}`)
    const result = spawnSync(spec.bin, spec.args(item.prompt), {
      cwd: workspace,
      encoding: 'utf8',
      timeout: 600000,
      maxBuffer: 64 * 1024 * 1024
    })
    const out = `${result.stdout || ''}${result.stderr || ''}`
    const usage = spec.usage?.(out) ?? null
    if (item.kind === 'trigger') {
      const got = spec.invoked(out, item.skill.name)
      return { ...item, skill: item.skill.name, ok: got === item.expected, usage, ...where(workspace) }
    }
    const allowRun = allowChecks || (trustedRoot !== null && isInside(trustedRoot, item.skill.dir))
    const skillDir = path.join(workspace, spec.skillsDir, item.skill.name)
    const checks = (item.case.checks || []).map((c) =>
      runCheck(c, { base: workspace, skillDir, scriptDir: item.skill.dir, workspace, allowRun })
    )
    return {
      ...item,
      skill: item.skill.name,
      case: item.case.id,
      ok: result.status === 0 && checks.every((c) => c.ok),
      manual: !checks.length,
      baseline: Boolean(item.baseline),
      usage,
      checks,
      ...where(workspace)
    }
  })
}
