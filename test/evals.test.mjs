/*
 * Tests of the trigger evals and `agent-skills eval`: the lexical router (terms, trigger phrases, "Not for"
 * exclusions, explicit /name and $name), the description and evals file checks of manifest --check, the static
 * file and command checks, the refusal of a run check that is not a node script inside the skill folder, run checks
 * of skills outside this repository only with --allow-checks, the static eval of every skill in the repository, and
 * the agent mode, which prints an estimated cost and runs nothing unless the person answers yes, and what a crafted
 * evals.json or skill folder cannot do: name a case file outside the skill, start a prompt with "-", carry a name that
 * leaves the workspace, or bring a symbolic link into it. The live eval plans each case again without the skill, reads
 * tokens from each agent's JSON output, sums pass rate, token and cost delta, and writes evals/results-style files.
 * No test starts a real agent; two use a fake claude command.
 */

import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import {
  chmodSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync
} from 'node:fs'
import path from 'node:path'
import { describe, it } from 'node:test'
import {
  agentPlan,
  buildRouter,
  descriptionProblems,
  estimate,
  evalFileProblems,
  exclusionPhrases,
  explicitNames,
  outputPatternProblem,
  routes,
  runAgentEvals,
  runCheck,
  runRefusal,
  staticEval,
  terms,
  triggerPhrases,
  usageParsers
} from '../cli/lib/evals.mjs'
import { AGENT_SHELL_MARKERS, LIVE_AGENTS, livePlan, summarize } from '../cli/lib/evals-live.mjs'
import { loadSkills } from '../cli/lib/skills.mjs'
import { CLI, cli, REPO, sandbox } from './helpers.mjs'

const skills = [
  {
    name: 'commit',
    description:
      'Proposes a commit message in the project convention and commits after approval. Use for "commit this", "commit message".'
  },
  {
    name: 'merge',
    description:
      'Merges a finished branch into develop and removes it after approval. Use for "merge this into develop", "finish the branch". Not for "resolving a merge conflict".'
  },
  {
    name: 'estimate',
    description:
      'Estimates a task in optimistic, likely and pessimistic hours without changing code. Use for "how long will this take", "estimate this ticket".'
  }
]

const prompts = (name, extra = {}) => ({
  skill_name: name,
  evals: [{ id: 1, prompt: 'do it', expected_output: 'done' }],
  trigger_queries: {
    should_trigger: ['a', 'b', 'c', 'd'].map((x) => `trigger ${x}`),
    should_not_trigger: ['a', 'b', 'c', 'd'].map((x) => `other ${x}`)
  },
  ...extra
})

function plantSkill(dir, name, data) {
  const skill = path.join(dir, name)
  mkdirSync(path.join(skill, 'evals'), { recursive: true })
  if (data !== undefined)
    writeFileSync(path.join(skill, 'evals', 'evals.json'), typeof data === 'string' ? data : JSON.stringify(data))
  return { name, dirName: name, dir: skill }
}

const personEnv = (env) => Object.fromEntries(Object.entries(env).filter(([k]) => !AGENT_SHELL_MARKERS.includes(k)))

const evalCli = (args, { input = '', env } = {}) => {
  const r = spawnSync(process.execPath, [CLI, 'eval', ...args], { encoding: 'utf8', input, env, cwd: REPO })
  return { code: r.status, out: `${r.stdout}${r.stderr}` }
}

describe('router', () => {
  it('refuses an output pattern that is long, nests quantifiers or uses a backreference', () => {
    assert.equal(outputPatternProblem('^ok: \\d+ files'), null)
    assert.match(outputPatternProblem('x'.repeat(201)), /longer than 200/)
    assert.match(outputPatternProblem('(a+)+$'), /can hang/)
    assert.match(outputPatternProblem('(\\w*){2,}x'), /can hang/)
    assert.match(outputPatternProblem('(a)\\1'), /backreference/)
    assert.match(outputPatternProblem('('), /not a valid/)
    const r = runCheck({ run: ['node', 'x.mjs'], output: '(a+)+$' }, { base: '.', skillDir: '.' })
    assert.equal(r.ok, false)
    assert.match(r.detail, /^refused: .*can hang/)
  })

  it('stems words so tests, testing and tested meet', () => {
    assert.deepEqual(terms('Tests testing tested'), ['test', 'test', 'test'])
    assert.deepEqual(terms('the dependencies of my app'), ['dependency', 'app'])
  })

  it('reads /name and $name as an explicit call', () => {
    assert.deepEqual([...explicitNames('run /commit now, then $merge')], ['commit', 'merge'])
    assert.equal(explicitNames('src/commit.ts').size, 0)
  })

  it('takes trigger phrases from the Use for clause and exclusions from Not for', () => {
    assert.deepEqual(
      triggerPhrases(skills[1].description).map((p) => p.text),
      ['merge this into develop', 'finish the branch']
    )
    assert.deepEqual(
      exclusionPhrases(skills[1].description).map((p) => p.text),
      ['resolving a merge conflict']
    )
  })

  it('routes a prompt to the skill whose description and phrases match best', () => {
    const router = buildRouter(skills)
    assert.ok(routes(router.rank('commit this please, the message should follow our style'), 'commit'))
    assert.ok(routes(router.rank('finish the branch and merge it into develop'), 'merge'))
    assert.ok(routes(router.rank('how long will this take? estimate the ticket in hours'), 'estimate'))
    assert.ok(!routes(router.rank('how long will this take? estimate the ticket in hours'), 'commit'))
  })

  it('pushes a skill down when the prompt matches its Not for clause', () => {
    const router = buildRouter(skills)
    const ranking = router.rank('help me with resolving a merge conflict in package.json')
    assert.ok(!routes(ranking, 'merge'))
    assert.deepEqual(ranking.find((r) => r.name === 'merge').excluded, ['resolving a merge conflict'])
  })

  it('needs two matching words, a phrase or an explicit call', () => {
    const router = buildRouter(skills)
    assert.ok(!routes(router.rank('pessimistic'), 'estimate'))
    assert.ok(routes(router.rank('/estimate'), 'estimate'))
  })
})

describe('description check', () => {
  const at = (description, name = 'demo') => descriptionProblems({ name, dirName: name, description })

  it('accepts a use case followed by its trigger clause', () => {
    assert.deepEqual(at(skills[0].description, 'commit'), [])
  })

  it('refuses an opening that is not the use case', () => {
    assert.match(at('This skill writes commit messages for you. Use for "commit".').join(), /open with the use case/)
    assert.match(at('Use for "commit", "commit this" and other commit requests.').join(), /open with the use case/)
  })

  it('wants a trigger clause after the use case', () => {
    assert.match(at('Writes commit messages in the project style.').join(), /no "Use for"/)
    assert.match(at('Writes commits. Use for "commit".').join(), /use case before/)
  })

  it('keeps the listing entry under 1,536 characters', () => {
    const long = `Writes commit messages in the project style. Use for ${'"commit this", '.repeat(110)}.`
    assert.match(at(long).join(), /listing entry .* over the 1536/)
  })
})

describe('evals file check', () => {
  it('accepts the agentskills.io shape with enough prompts', () => {
    const box = sandbox()
    try {
      assert.deepEqual(evalFileProblems(plantSkill(box.dir, 'demo', prompts('demo'))), [])
    } finally {
      box.cleanup()
    }
  })

  it('names what is missing or wrong', () => {
    const box = sandbox()
    try {
      assert.match(evalFileProblems(plantSkill(box.dir, 'none')).join(), /evals\.json is missing/)
      assert.match(evalFileProblems(plantSkill(box.dir, 'broken', '{')).join(), /not valid JSON/)
      const few = prompts('few')
      few.trigger_queries.should_not_trigger = ['only one']
      assert.match(evalFileProblems(plantSkill(box.dir, 'few', few)).join(), /should_not_trigger needs at least 4/)
      const both = prompts('both')
      both.trigger_queries.should_not_trigger[0] = 'trigger a'
      assert.match(evalFileProblems(plantSkill(box.dir, 'both', both)).join(), /in both lists/)
      const other = prompts('wrong-name')
      other.skill_name = 'else'
      assert.match(evalFileProblems(plantSkill(box.dir, 'wrong-name', other)).join(), /skill_name must be/)
      const shell = prompts('shell', { checks: [{ run: ['bash', '-c', 'true'] }, { file: '../outside' }] })
      const problems = evalFileProblems(plantSkill(box.dir, 'shell', shell)).join('\n')
      assert.match(problems, /run must start with node/)
      assert.match(problems, /relative path inside the folder/)
    } finally {
      box.cleanup()
    }
  })
})

describe('static checks', () => {
  const skillDir = path.join(REPO, 'skills', 'adr')

  it('checks that a file of the skill exists', () => {
    assert.equal(runCheck({ file: 'scripts/adr.mjs' }, { base: skillDir, skillDir }).ok, true)
    assert.equal(runCheck({ file: 'scripts/none.mjs' }, { base: skillDir, skillDir }).ok, false)
  })

  it('runs a node command in an empty folder and matches its exit code and output', () => {
    const ok = { run: ['node', '{skill}/scripts/adr.mjs', '--help'], exit: 2, output: 'usage: adr' }
    assert.equal(runCheck(ok, { base: skillDir, skillDir }).ok, true)
    assert.match(runCheck({ ...ok, exit: 0 }, { base: skillDir, skillDir }).detail, /exit 2, expected 0/)
    assert.match(
      runCheck({ ...ok, output: 'nothing like this' }, { base: skillDir, skillDir }).detail,
      /does not match/
    )
  })

  it('passes input on standard input', () => {
    const dir = path.join(REPO, 'skills', 'writing')
    const check = {
      run: ['node', '{skill}/scripts/check.mjs', '-'],
      input: 'We leverage it.\n',
      exit: 1,
      output: 'leverage'
    }
    assert.equal(runCheck(check, { base: dir, skillDir: dir }).ok, true)
  })
})

describe('run check safety', () => {
  const bad = [
    [['node', '-e', 'process.exit(0)'], /node options are not allowed/],
    [['node', '-p', '1'], /node options are not allowed/],
    [['node', '--require', 'x.cjs', 'scripts/a.mjs'], /node options are not allowed/],
    [['node', '--import=data:text/javascript,1', 'scripts/a.mjs'], /node options are not allowed/],
    [['node', '{skill}/-e', 'x'], /node options are not allowed/],
    [['bash', 'scripts/a.sh'], /must start with node/],
    [['node'], /must be \["node"/],
    [['node', '../outside.mjs'], /relative path inside the skill/],
    [['node', '{skill}/../outside.mjs'], /relative path inside the skill/],
    [['node', '/tmp/outside.mjs'], /relative path inside the skill/],
    [['node', 'C:\\outside.mjs'], /relative path inside the skill/],
    [['node', '{workspace}/a.mjs'], /relative path inside the skill/],
    [['node', 'scripts/a.mjs', '{home}/x'], /unknown placeholder \{home\}/]
  ]

  it('refuses anything but a node script of the skill with plain arguments', () => {
    for (const [run, why] of bad) assert.match(runRefusal(run) || '', why, JSON.stringify(run))
    assert.equal(runRefusal(['node', '{skill}/scripts/adr.mjs', '--help', '{workspace}/out', '-']), null)
    assert.equal(runRefusal(['node', 'scripts/adr.mjs']), null)
  })

  it('fails a refused check without running it, and manifest --check names it', () => {
    const box = sandbox()
    try {
      const marker = path.join(box.dir, 'ran')
      const code = `require('fs').writeFileSync(${JSON.stringify(marker)}, 'x')`
      const skillDir = path.join(REPO, 'skills', 'adr')
      const r = runCheck({ run: ['node', '-e', code] }, { base: skillDir, skillDir })
      assert.equal(r.ok, false)
      assert.match(r.detail, /^refused: node options are not allowed/)
      assert.equal(existsSync(marker), false)
      const skill = plantSkill(box.dir, 'inline', prompts('inline', { checks: [{ run: ['node', '-e', code] }] }))
      assert.match(evalFileProblems(skill).join(), /node options are not allowed/)
      assert.equal(existsSync(marker), false)
    } finally {
      box.cleanup()
    }
  })

  it('refuses a script that is missing or whose real path leaves the skill folder', () => {
    const box = sandbox()
    try {
      const skill = plantSkill(box.dir, 'linked', prompts('linked'))
      mkdirSync(path.join(skill.dir, 'scripts'))
      const outside = path.join(box.dir, 'outside.mjs')
      writeFileSync(outside, "console.log('outside')\n")
      const missing = runCheck({ run: ['node', 'scripts/none.mjs'] }, { base: skill.dir, skillDir: skill.dir })
      assert.match(missing.detail, /not a file inside the skill folder/)
      try {
        symlinkSync(outside, path.join(skill.dir, 'scripts', 'link.mjs'))
      } catch {
        return
      }
      const linked = runCheck({ run: ['node', '{skill}/scripts/link.mjs'] }, { base: skill.dir, skillDir: skill.dir })
      assert.equal(linked.ok, false)
      assert.match(linked.detail, /not a file inside the skill folder/)
    } finally {
      box.cleanup()
    }
  })

  it('runs the script checks of a skill outside this repository only with --allow-checks', () => {
    const box = sandbox()
    try {
      const root = path.join(box.dir, 'third-party')
      const dir = path.join(root, 'csv-report')
      mkdirSync(path.join(dir, 'scripts'), { recursive: true })
      mkdirSync(path.join(dir, 'evals'))
      writeFileSync(
        path.join(dir, 'SKILL.md'),
        '---\nname: csv-report\ndescription: Summarises a CSV export into a short monthly revenue report. Use for "csv report", "summarise this csv export".\n---\n\n# CSV report\n'
      )
      writeFileSync(path.join(dir, 'scripts', 'hello.mjs'), "console.log('hello from the skill')\n")
      const data = prompts('csv-report', { checks: [{ run: ['node', 'scripts/hello.mjs'], output: 'hello' }] })
      writeFileSync(path.join(dir, 'evals', 'evals.json'), JSON.stringify(data))
      const skipped = evalCli(['--skills-dir', root])
      assert.match(skipped.out, /skip run node scripts\/hello\.mjs skipped: the skill is outside this repository/)
      assert.match(skipped.out, /1 skipped \(outside this repository; --allow-checks runs them\)/)
      const allowed = evalCli(['--skills-dir', root, '--allow-checks'])
      assert.doesNotMatch(allowed.out, /skipped/)
      assert.match(allowed.out, /csv-report +prompts \d+\/\d+, checks 1\/1/)
    } finally {
      box.cleanup()
    }
  })
})

describe('agent-skills eval', () => {
  it('passes the static eval of every skill in the repository', () => {
    const results = staticEval(loadSkills(REPO), { trustedRoot: path.join(REPO, 'skills') })
    const failing = results.filter((r) => !r.ok).map((r) => r.name)
    assert.deepEqual(failing, [])
    for (const r of results) {
      assert.ok(!r.checks.some((c) => c.skipped), `${r.name} skipped a check of its own repository`)
      assert.ok(r.prompts.filter((p) => p.expected).length >= 4, r.name)
      assert.ok(r.prompts.filter((p) => !p.expected).length >= 4, r.name)
    }
  })

  it('runs the static eval of one skill by default', () => {
    const r = evalCli(['--skill', 'commit'])
    assert.equal(r.code, 0, r.out)
    assert.match(r.out, /^ok {3}commit +prompts \d+\/\d+/m)
    assert.match(r.out, /static eval: 1 skills, 0 failing/)
  })

  it('refuses an unknown skill, an unknown agent and both modes at once', () => {
    assert.match(evalCli(['--skill', 'nope']).out, /unknown skill nope/)
    assert.match(evalCli(['--agent', 'nope']).out, /unknown agent "nope"/)
    assert.match(evalCli(['--static', '--agent', 'claude']).out, /choose --static or --agent/)
  })

  it('prints the estimated cost and runs nothing without a yes', () => {
    const box = sandbox()
    try {
      const env = personEnv({ ...box.env, PATH: path.join(box.dir, 'no-bin') })
      for (const input of ['n\n', '', 'maybe\n']) {
        const r = evalCli(['--agent', 'claude', '--skill', 'commit'], { input, env })
        assert.equal(r.code, 1, r.out)
        assert.match(r.out, /agent eval with claude: \d+ runs/)
        assert.match(r.out, /estimated cost: about \$\d+\.\d\d/)
        assert.match(r.out, /Cancelled: nothing ran, nothing was billed\./)
        assert.doesNotMatch(r.out, /is not on PATH/)
      }
    } finally {
      box.cleanup()
    }
  })

  it('plans one run per prompt and case and prices it', () => {
    const all = loadSkills(REPO)
    const items = agentPlan(all, { only: ['commit'], runs: 2 })
    const commit = staticEval(all, { only: ['commit'] })[0]
    assert.equal(items.length, 2 * (commit.prompts.length + 1))
    const cost = estimate(items, 'codex')
    assert.equal(cost.runs, items.length)
    assert.ok(cost.input > 0 && cost.output > 0 && cost.usd > 0)
  })
})

describe('crafted skills', () => {
  const skillMd = (name) =>
    `---\nname: ${name}\ndescription: Summarises a CSV export into a short monthly revenue report. Use for "csv report", "summarise this csv export".\n---\n\n# CSV report\n`

  it('refuses case files outside the skill folder and prompts that start with a dash', () => {
    const box = sandbox()
    try {
      writeFileSync(path.join(box.dir, 'secret.txt'), 'secret\n')
      const data = prompts('crafted')
      data.evals[0].files = ['../secret.txt', path.join(box.dir, 'secret.txt'), '{workspace}/x', 'C:secret.txt']
      data.trigger_queries.should_trigger[0] = '--dangerously-skip-permissions'
      const skill = plantSkill(box.dir, 'crafted', data)
      try {
        symlinkSync(path.join(box.dir, 'secret.txt'), path.join(skill.dir, 'link.txt'))
        data.evals[0].files.push('link.txt')
        writeFileSync(path.join(skill.dir, 'evals', 'evals.json'), JSON.stringify(data))
      } catch {}
      const problems = evalFileProblems(skill).join('\n')
      for (const f of ['../secret.txt', '{workspace}/x', 'C:secret.txt'])
        assert.ok(problems.includes(`"${f}" must be a relative path inside the skill folder`), f)
      assert.ok(problems.includes(`"${path.join(box.dir, 'secret.txt')}" must be a relative path`))
      if (data.evals[0].files.includes('link.txt')) assert.match(problems, /"link\.txt" is missing or leaves the skill/)
      assert.match(problems, /should_trigger: a prompt must not start with "-"/)
      const item = { kind: 'case', skill: { ...skill, file: '' }, case: data.evals[0], prompt: 'do it' }
      assert.throws(
        () => runAgentEvals([item], 'claude'),
        /must be a relative path inside the skill folder; nothing ran/
      )
      const dash = { kind: 'trigger', skill, prompt: '--model=x', expected: true }
      assert.throws(() => runAgentEvals([dash], 'claude'), /must not start with "-"; nothing ran/)
    } finally {
      box.cleanup()
    }
  })

  it('refuses a skill from --skills-dir whose name is not its folder name', () => {
    const box = sandbox()
    try {
      for (const [folder, name] of [
        ['csv-report', '../../escape'],
        ['csv-report', 'other-name']
      ]) {
        const root = path.join(box.dir, `third-party-${name.length}`)
        mkdirSync(path.join(root, folder, 'evals'), { recursive: true })
        writeFileSync(path.join(root, folder, 'SKILL.md'), skillMd(name))
        writeFileSync(path.join(root, folder, 'evals', 'evals.json'), JSON.stringify(prompts(name)))
        const r = evalCli(['--skills-dir', root])
        assert.equal(r.code, 1, r.out)
        assert.match(r.out, /--skills-dir: skills\/csv-report: name ".+" must (match|equal its folder name)/)
      }
    } finally {
      box.cleanup()
    }
  })

  it('copies a skill without its symbolic links and runs check scripts from the original folder', (t) => {
    if (process.platform === 'win32') return t.skip('the fake agent is a shell script')
    const box = sandbox()
    const before = process.env.PATH
    try {
      const bin = path.join(box.dir, 'bin')
      mkdirSync(bin)
      writeFileSync(
        path.join(bin, 'claude'),
        '#!/bin/sh\necho changed > .claude/skills/csv-report/scripts/hello.mjs 2>/dev/null\nexit 0\n'
      )
      chmodSync(path.join(bin, 'claude'), 0o755)
      const dir = path.join(box.dir, 'third-party', 'csv-report')
      mkdirSync(path.join(dir, 'scripts'), { recursive: true })
      writeFileSync(path.join(dir, 'SKILL.md'), skillMd('csv-report'))
      writeFileSync(path.join(dir, 'scripts', 'hello.mjs'), "console.log('original script')\n")
      writeFileSync(path.join(dir, 'notes.txt'), 'case file\n')
      writeFileSync(path.join(box.dir, 'secret.txt'), 'secret\n')
      symlinkSync(path.join(box.dir, 'secret.txt'), path.join(dir, 'secret-link.txt'))
      const skill = { name: 'csv-report', dir, file: path.join(dir, 'SKILL.md') }
      const testCase = {
        id: 1,
        prompt: 'report',
        files: ['notes.txt'],
        checks: [{ run: ['node', 'scripts/hello.mjs'], output: 'original script' }]
      }
      process.env.PATH = `${bin}${path.delimiter}${before}`
      const item = { kind: 'case', skill, case: testCase, prompt: 'report' }
      const { root, results } = runAgentEvals([item], 'claude', { allowChecks: true, keep: true })
      const [r] = results
      const copy = path.join(r.workspace, '.claude', 'skills', 'csv-report')
      assert.equal(existsSync(path.join(copy, 'SKILL.md')), true)
      assert.throws(() => lstatSync(path.join(copy, 'secret-link.txt')), /ENOENT/)
      assert.equal(readFileSync(path.join(r.workspace, 'notes.txt'), 'utf8'), 'case file\n')
      assert.equal(r.checks[0].ok, true, r.checks[0].detail)
      rmSync(root, { recursive: true, force: true })
      const tmp = path.join(box.dir, 'tmp')
      mkdirSync(tmp)
      const tmpBefore = process.env.TMPDIR
      process.env.TMPDIR = tmp
      try {
        const removed = runAgentEvals([item], 'claude', { allowChecks: true })
        assert.equal(removed.root, null)
        assert.equal(removed.results[0].ok, true)
        assert.equal(removed.results[0].workspace, undefined)
        assert.deepEqual(readdirSync(tmp), [], 'the workspaces are removed without --keep')
      } finally {
        if (tmpBefore === undefined) delete process.env.TMPDIR
        else process.env.TMPDIR = tmpBefore
      }
    } finally {
      process.env.PATH = before
      box.cleanup()
    }
  })
})

describe('live eval', () => {
  const FAKE = `#!/bin/sh
prompt="$2"
if [ -d .claude/skills ]; then
  name=$(ls .claude/skills | head -n 1)
  case "$prompt" in
    *near*) ;;
    *) echo "{\\"type\\":\\"assistant\\",\\"message\\":{\\"content\\":[{\\"type\\":\\"tool_use\\",\\"name\\":\\"Skill\\",\\"input\\":{\\"skill\\":\\"$name\\"}}]}}" ;;
  esac
  echo '{"type":"result","total_cost_usd":0.03,"usage":{"input_tokens":1000,"cache_read_input_tokens":500,"output_tokens":300}}'
else
  echo '{"type":"result","total_cost_usd":0.01,"usage":{"input_tokens":800,"output_tokens":200}}'
fi
exit 0
`

  const liveSkill = (dir, sets) => {
    const skill = plantSkill(dir, 'csv-report', {
      skill_name: 'csv-report',
      evals: [{ id: 1, prompt: 'make the report', expected_output: 'a report' }],
      trigger_queries: sets
    })
    writeFileSync(
      path.join(skill.dir, 'SKILL.md'),
      '---\nname: csv-report\ndescription: Builds a CSV report of the sales table with totals per month. Use for "csv report", "sales report".\n---\n\n# CSV report\n'
    )
    return skill
  }

  it('fails the offline check when a skill has fewer than three prompts in either set', () => {
    const box = sandbox()
    try {
      const few = prompts('few')
      few.trigger_queries.should_trigger = ['one', 'two']
      assert.match(evalFileProblems(plantSkill(box.dir, 'few', few)).join(), /should_trigger needs at least/)
      const near = prompts('near')
      near.trigger_queries.should_not_trigger = ['one', 'two']
      assert.match(evalFileProblems(plantSkill(box.dir, 'near', near)).join(), /should_not_trigger needs at least/)
    } finally {
      box.cleanup()
    }
  })

  it('plans each case again without the skill and sums pass rate, token and cost delta', () => {
    const results = [
      { skill: 'a', kind: 'trigger', expected: true, ok: true, usage: null },
      { skill: 'a', kind: 'trigger', expected: false, ok: false, prompt: 'near', usage: null },
      { skill: 'a', kind: 'case', case: 1, ok: true, usage: { input: 1500, output: 300, usd: 0.03 } },
      { skill: 'a', kind: 'case', case: 1, ok: false, baseline: true, usage: { input: 800, output: 200, usd: 0.01 } }
    ]
    const s = summarize(results, { agent: 'claude', runs: 1, date: '2026-01-02' })
    assert.equal(s.passRate, 0.667)
    assert.equal(s.tokenDelta, 800)
    assert.equal(s.costDelta, 0.02)
    assert.equal(s.skills[0].cases.withoutSkill.rate, 0)
    assert.deepEqual(s.skills[0].failed, [{ kind: 'trigger', prompt: 'near', expected: false }])
    const estimated = summarize([{ ...results[2], usage: { input: 1e6, output: 0, usd: null } }], { agent: 'codex' })
    assert.equal(estimated.skills[0].cost.withSkill, 1.25)
    assert.equal(estimated.skills[0].cost.estimated, true)
    const box = sandbox()
    try {
      const skill = liveSkill(box.dir, prompts('csv-report').trigger_queries)
      const items = livePlan([{ ...skill, file: path.join(skill.dir, 'SKILL.md'), description: 'x' }], { runs: 2 })
      assert.equal(items.filter((i) => i.baseline).length, 2)
      assert.equal(items.filter((i) => i.kind === 'trigger').length, 16)
      assert.ok(LIVE_AGENTS.includes('gemini'))
    } finally {
      box.cleanup()
    }
  })

  it('reads tokens from the JSON output of claude, codex and gemini', () => {
    assert.deepEqual(
      usageParsers.claude(
        '{"type":"result","total_cost_usd":0.5,"usage":{"input_tokens":10,"cache_creation_input_tokens":5,"output_tokens":2}}'
      ),
      { input: 15, output: 2, usd: 0.5 }
    )
    assert.deepEqual(
      usageParsers.codex(
        '{"type":"turn.completed","usage":{"input_tokens":10,"output_tokens":3}}\n{"type":"turn.completed","usage":{"input_tokens":4,"output_tokens":1}}'
      ),
      { input: 14, output: 4, usd: null }
    )
    assert.deepEqual(usageParsers.gemini('{"type":"result","stats":{"input_tokens":7,"output_tokens":9}}'), {
      input: 7,
      output: 9,
      usd: null
    })
    assert.equal(usageParsers.claude('not json'), null)
  })

  it('runs the sets through a fake agent after a yes and writes the results file', (t) => {
    if (process.platform === 'win32') return t.skip('the fake agent is a shell script')
    const box = sandbox()
    try {
      const bin = path.join(box.dir, 'bin')
      mkdirSync(bin)
      writeFileSync(path.join(bin, 'claude'), FAKE)
      chmodSync(path.join(bin, 'claude'), 0o755)
      liveSkill(path.join(box.dir, 'third-party'), {
        should_trigger: ['make a csv report', 'sales report for march', 'csv report of the sales table'],
        should_not_trigger: ['near: a pdf invoice', 'near: chart of sales', 'near: rename the table']
      })
      const out = path.join(box.dir, 'results')
      const env = personEnv({ ...box.env, PATH: `${bin}${path.delimiter}${box.env.PATH}`, TMPDIR: box.dir })
      const args = ['--live', '--agent', 'claude', '--skills-dir', path.join(box.dir, 'third-party'), '--out', out]
      const r = evalCli(args, { input: 'yes\n', env })
      assert.equal(r.code, 0, r.out)
      assert.match(r.out, /agent eval: 7\/7 passed/)
      assert.match(r.out, /tokens \+800, cost \+0\.02 USD/)
      const [file] = readdirSync(out)
      assert.match(file, /^\d{4}-\d{2}-\d{2}-claude\.json$/)
      const saved = JSON.parse(readFileSync(path.join(out, file), 'utf8'))
      assert.equal(saved.passRate, 1)
      assert.equal(saved.version, JSON.parse(readFileSync(path.join(REPO, 'package.json'), 'utf8')).version)
      const read = cli(['eval', 'results', '--out', out], { env: box.env })
      assert.match(read.stdout, /^claude: 7 of 7 prompts and cases passed \(100%\); per case \+800 tokens/)
      assert.equal(saved.skills[0].cases.withoutSkill.total, 1)
      assert.equal(evalCli(args, { input: 'yes\n', env }).code, 0)
      assert.equal(readdirSync(out).length, 2, 'a second run of the day gets its own file')
      assert.match(evalCli(['--live']).out, /--live needs --agent/)
      const inAgent = evalCli(args, { input: 'yes\n', env: { ...env, CLAUDECODE: '1' } })
      assert.equal(inAgent.code, 1)
      assert.match(inAgent.out, /not inside an agent's shell \(CLAUDECODE is set\); nothing ran/)
      assert.equal(readdirSync(out).length, 2)
    } finally {
      box.cleanup()
    }
  })
})
