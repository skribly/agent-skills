/*
 * Tests the scripts that read a file and work something out: plan.mjs and the hints of spec.mjs, trace.mjs and
 * flaky.mjs of debug, explain.mjs of perf-backend, ci-timing.mjs of ci-setup, docker-context.mjs of docker,
 * installed.mjs of framework-guide and the lock rules of migration-lint.mjs.
 */

import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { describe, it } from 'node:test'
import { highestRate, runsNeeded } from '../skills/debug/scripts/flaky.mjs'
import { parseTrace } from '../skills/debug/scripts/trace.mjs'
import { ignored, parseIgnore } from '../skills/docker/scripts/docker-context.mjs'
import { covers } from '../skills/framework-guide/scripts/installed.mjs'
import { analyse, parse } from '../skills/perf-backend/scripts/explain.mjs'
import { checkPlan, nextTask, parsePlan, waves } from '../skills/plan/scripts/plan.mjs'
import { hintsOf } from '../skills/spec/scripts/spec.mjs'
import { initRepo, REPO, sandbox } from './helpers.mjs'

const script = (skill, name) => path.join(REPO, 'skills', skill, 'scripts', name)
const run = (file, args, { cwd, env, input }) => {
  const r = spawnSync(process.execPath, [file, ...args], { cwd, env, input, encoding: 'utf8' })
  return { code: r.status, out: `${r.stdout}${r.stderr}` }
}
function box(t, files = {}) {
  const b = sandbox()
  t.after(b.cleanup)
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(b.project, name)), { recursive: true })
    writeFileSync(path.join(b.project, name), text)
  }
  return { ...b, cwd: b.project }
}

const PLAN = `# Export orders
Status: draft
Why: support copies them by hand
Out of scope: PDF
Risks: many orders - fallback: a year at most
## Tasks
1. export-one - a file - check: npm test -- export
2. export-large - streamed - check: npm run bench
   After: 1
3. export-button - a button - check: the button is on the orders page
   After: 1
Done when: a customer opens the file
`

describe('plan.mjs', () => {
  it('accepts a good plan and puts independent tasks in one wave', () => {
    const plan = parsePlan(PLAN)
    assert.deepEqual(checkPlan(PLAN).problems, [])
    assert.deepEqual(
      waves(plan.tasks).map((w) => w.map((x) => x.n ?? x.number)),
      [[1], [2, 3]]
    )
    assert.equal(nextTask(plan.tasks).slug, 'export-one')
  })

  it('refuses a vague check, a task that waits for a later one and a missing line', () => {
    const bad = PLAN.replace('check: npm test -- export', 'check: works correctly\n   After: 2').replace(
      /^Risks.*\n/m,
      ''
    )
    const text = checkPlan(bad).problems.join('\n')
    assert.match(text, /works correctly/)
    assert.match(text, /waits for task 2/)
    assert.match(text, /Risks/)
  })

  it('writes a plan once, with the README of the folder', (t) => {
    const b = box(t)
    assert.equal(run(script('plan', 'plan.mjs'), ['new', 'export'], b).code, 0)
    assert.ok(existsSync(path.join(b.project, '.tasks/plans/export.md')))
    assert.ok(existsSync(path.join(b.project, '.tasks/plans/README.md')))
    assert.notEqual(run(script('plan', 'plan.mjs'), ['new', 'export'], b).code, 0)
    assert.notEqual(run(script('plan', 'plan.mjs'), ['new', '../out'], b).code, 0)
    assert.equal(run(script('plan', 'plan.mjs'), ['check', 'export'], b).code, 1)
  })
})

describe('spec.mjs hints', () => {
  const SPEC =
    '# A\n\nStatus: draft\n\n## Scope\n\n- In: a\n- Out: b\n\n## Touches\n\n- `src/none.ts`: x\n\n## Phases\n\n### Phase 1\n\n- [ ] a\n\nCheck: works correctly\n'
  it('names a vague check and a path that does not exist', (t) => {
    const b = box(t)
    const hints = hintsOf(SPEC, b.project).join('\n')
    assert.match(hints, /works correctly/)
    assert.match(hints, /src\/none\.ts does not exist/)
  })

  it('is quiet about a new file, a real check and a scope that is cut', (t) => {
    const good = SPEC.replace('- `src/none.ts`: x', '- `src/none.ts` (new): x').replace('works correctly', '`npm test`')
    assert.deepEqual(hintsOf(good, box(t).project), [])
    assert.match(hintsOf(good.replace('- Out: b\n', ''), '.').join(), /nothing is out/)
  })
})

describe('trace.mjs', () => {
  it('reads the traces of Node.js, Python, PHP and Java', () => {
    const lines = {
      js: 'TypeError: x\n    at total (/app/src/a.js:2:16)\n    at /app/src/b.js:6:4\n',
      py: 'Traceback (most recent call last):\n  File "/app/src/a.py", line 3, in total\n    return x\nValueError: bad\n',
      php: 'PHP Fatal error:  Uncaught Error: x in /app/src/a.php:12\nStack trace:\n#0 /app/src/b.php(7): total()\n',
      java: 'java.lang.IllegalStateException: x\n\tat com.shop.Order.total(Order.java:41)\n'
    }
    for (const [name, text] of Object.entries(lines)) assert.ok(parseTrace(text).frames.length >= 1, name)
  })

  it('maps a container path to the project and shows the source line', (t) => {
    const b = box(t, { 'src/a.js': 'const a = 1;\nboom(a);\n' })
    initRepo(b.project, b.env)
    spawnSync('git', ['add', '.'], b)
    const input = 'Error: boom\n    at x (/srv/app/src/a.js:2:1)\n    at y (/srv/app/node_modules/z/i.js:1:1)\n'
    const { code, out } = run(script('debug', 'trace.mjs'), [], { ...b, input })
    assert.equal(code, 0, out)
    assert.match(out, /in this project: 1/)
    assert.match(out, /src\/a\.js:2/)
    assert.match(out, /boom\(a\);/)
    assert.equal(run(script('debug', 'trace.mjs'), [], { ...b, input: 'nothing here\n' }).code, 2)
  })
})

describe('flaky.mjs', () => {
  it('does the sums', () => {
    assert.equal(runsNeeded(0.25), 11)
    assert.equal(runsNeeded(0.5), 5)
    assert.ok(Math.abs(highestRate(20) - 0.139) < 0.001)
  })

  it('counts the failures of a command that fails every third time', (t) => {
    const code =
      "const f=require('fs');let n=0;try{n=+f.readFileSync('n','utf8')}catch{}f.writeFileSync('n',String(++n));if(n%3===0){console.error('Error: late');process.exit(1)}"
    const b = box(t, { 'a.cjs': code })
    const { code: exit, out } = run(script('debug', 'flaky.mjs'), ['--runs', '6', '--', process.execPath, 'a.cjs'], b)
    assert.equal(exit, 1, out)
    assert.match(out, /2 of 6 run\(s\) failed/)
    assert.match(out, /Error: late/)
    assert.equal(run(script('debug', 'flaky.mjs'), ['--runs', '3', '--', process.execPath, '-e', '0'], b).code, 0)
  })
})

const PG = `Nested Loop  (cost=0.00..900.00 rows=10 width=40) (actual time=0.050..790.000 rows=4200 loops=1)
  ->  Seq Scan on orders o  (cost=0.00..700.00 rows=12 width=32) (actual time=0.020..310.000 rows=4200 loops=1)
        Filter: (status = 'open'::text)
        Rows Removed by Filter: 995800
  ->  Index Scan using customers_pkey on customers c  (cost=0.00..8.00 rows=1 width=8) (actual time=0.110..0.112 rows=1 loops=4200)
Planning Time: 0.300 ms
Execution Time: 795.000 ms
`

describe('explain.mjs', () => {
  it('gives every step its own time and blames the lowest wrong estimate', () => {
    const r = analyse(parse(PG))
    assert.match(r.ranked[0].label, /Index Scan/)
    assert.ok(Math.abs(r.ranked[0].self - 470.4) < 0.1)
    assert.deepEqual(
      r.findings.map((f) => f.rule),
      ['many-loops', 'filter-throws-away', 'wrong-estimate']
    )
    assert.match(r.findings[2].node, /Seq Scan on orders/)
  })

  it('reads the JSON form the same way', () => {
    const plan = [
      {
        Plan: {
          'Node Type': 'Seq Scan',
          'Relation Name': 'orders',
          'Plan Rows': 10,
          'Actual Rows': 10,
          'Actual Loops': 1,
          'Actual Total Time': 5
        },
        'Execution Time': 6
      }
    ]
    const r = analyse(parse(JSON.stringify(plan)))
    assert.equal(r.total, 6)
    assert.deepEqual(r.findings, [])
  })

  it('says when there is no plan and when there are no times', (t) => {
    const b = box(t)
    assert.equal(run(script('perf-backend', 'explain.mjs'), [], { ...b, input: 'hello\n' }).code, 2)
    const { out } = run(script('perf-backend', 'explain.mjs'), [], {
      ...b,
      input: 'Seq Scan on orders  (cost=0.00..7.00 rows=12 width=32)\n'
    })
    assert.match(out, /no times: run it with ANALYZE/)
  })
})

describe('ci-timing.mjs', () => {
  it('names the job everybody waits for', (t) => {
    const at = (m) => `2026-05-04T10:${String(m).padStart(2, '0')}:00Z`
    const job = (name, a, b, steps) => ({ name, startedAt: at(a), completedAt: at(b), conclusion: 'success', steps })
    const step = (name, a, b) => ({ name, startedAt: at(a), completedAt: at(b) })
    const jobs = [job('lint', 0, 1, [step('npm ci', 0, 1)]), job('test', 1, 9, [step('npm test', 2, 9)])]
    const { code, out } = run(script('ci-setup', 'ci-timing.mjs'), [], { ...box(t), input: JSON.stringify({ jobs }) })
    assert.equal(code, 0, out)
    assert.match(out, /waited 9m 00s/)
    assert.match(out, /test alone decides the wait/)
    assert.equal(run(script('ci-setup', 'ci-timing.mjs'), [], { ...box(t), input: '{}' }).code, 2)
  })
})

describe('docker-context.mjs', () => {
  it('follows the documented order of .dockerignore', () => {
    const rules = parseIgnore('# comment\nnode_modules\n**/*.log\n*.md\n!README.md\n')
    const cases = {
      'node_modules/a/b.js': true,
      'a/b/c.log': true,
      'x.md': true,
      'README.md': false,
      'docs/x.md': false
    }
    for (const [file, want] of Object.entries(cases)) assert.equal(Boolean(ignored(rules, file)), want, file)
  })

  it('finds an env file until it is ignored', (t) => {
    const b = box(t, { '.env': 'A=placeholder\n', 'src/a.js': 'a\n' })
    const before = run(script('docker', 'docker-context.mjs'), [], b)
    assert.equal(before.code, 1, before.out)
    assert.match(before.out, /high +\.env/)
    writeFileSync(path.join(b.project, '.dockerignore'), '.env*\n')
    assert.equal(run(script('docker', 'docker-context.mjs'), [], b).code, 0)
  })

  it('the Dockerfiles of the skill pass its own linter', (t) => {
    const text = readFileSync(path.join(REPO, 'skills/docker/reference/dockerfiles.md'), 'utf8')
    const files = [...text.matchAll(/```dockerfile\n([\s\S]*?)```/g)].map((m, i) => [`s${i}/Dockerfile`, m[1]])
    assert.ok(files.length >= 6)
    const b = box(t, Object.fromEntries(files))
    initRepo(b.project, b.env)
    const { out } = run(
      script('docker', 'docker-lint.mjs'),
      files.map(([f]) => f),
      b
    )
    assert.doesNotMatch(out, /^high/m, out)
  })
})

describe('installed.mjs', () => {
  it('compares a version with a range of a rule', () => {
    assert.equal(covers('16+', '16.0.3'), true)
    assert.equal(covers('16+', '15.4.0'), false)
  })

  it('reads the installed version before the range and looks a symbol up', (t) => {
    const b = box(t, {
      'package.json': '{"dependencies":{"hono":"^4.0.0"}}',
      'node_modules/hono/package.json': '{"name":"hono","version":"4.9.2"}',
      'node_modules/hono/dist/index.d.ts': 'export declare class Hono {}\n'
    })
    const found = run(script('framework-guide', 'installed.mjs'), ['hono', '--find', 'Hono'], b)
    assert.equal(found.code, 0, found.out)
    assert.match(found.out, /hono 4\.9\.2 \(node_modules\)/)
    assert.match(found.out, /index\.d\.ts:1/)
    assert.equal(run(script('framework-guide', 'installed.mjs'), ['hono', '--find', 'Nope'], b).code, 1)
  })
})

describe('migration-lint.mjs, lock rules', () => {
  const lint = (t, sql) =>
    run(script('db-migrations', 'migration-lint.mjs'), ['migrations/2.sql'], box(t, { 'migrations/2.sql': sql })).out
  it('names the rewrite and the locks', (t) => {
    assert.match(lint(t, 'ALTER TABLE a ADD COLUMN t uuid DEFAULT gen_random_uuid();\n'), /rewrite-default/)
    assert.match(lint(t, 'DROP INDEX a_old;\n'), /drop-index-locks/)
    assert.match(lint(t, 'ALTER TABLE a ADD CONSTRAINT a_u UNIQUE (b);\n'), /unique-locks/)
    assert.match(lint(t, 'BEGIN;\nCREATE INDEX CONCURRENTLY i ON a (b);\nCOMMIT;\n'), /concurrently-in-transaction/)
  })

  it('accepts the safe forms', (t) => {
    assert.match(lint(t, 'ALTER TABLE a ADD COLUMN n int DEFAULT 0;\n'), /0 finding/)
    assert.match(lint(t, 'DROP INDEX CONCURRENTLY a_old;\n'), /0 finding/)
    assert.match(lint(t, 'ALTER TABLE a ADD CONSTRAINT a_u UNIQUE USING INDEX a_u_idx;\n'), /0 finding/)
  })
})
