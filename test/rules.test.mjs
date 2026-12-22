/*
 * Tests of the rule dictionary (cli/lib/rules.mjs and `agent-skills rules`): every shipped rule has an id that
 * matches its folder, one sentence, a severity, the files it applies to, a public source and a bad and a good
 * example; rules.json is regenerated and checked; rules are picked by technology, file and severity; pattern checks
 * are safe, fit their examples and report findings with file, line, rule id and source; every rule without a check
 * says why it is review-only, and the report counts those rules. Without --tech only the technologies found in the
 * project run (plus the stack-free groups), rules for a newer version than the installed one are skipped and counted.
 * `.skribly/rules.json` leaves out the findings it names (a folder, a pattern, or a pattern limited to some rules),
 * counts them, and refuses an unknown rule id or a malformed entry.
 */

import assert from 'node:assert/strict'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { describe, it } from 'node:test'
import {
  appliesTo,
  checkPatternProblem,
  checkProject,
  compareVersions,
  dotnetVersion,
  formatFindings,
  loadRules,
  readRulesConfig,
  readRulesIndex,
  ruleProblems,
  rulesIndex,
  rulesPage,
  rulesProblems,
  selectRules,
  serializeRules,
  skillReferences,
  STACK_FREE
} from '../cli/lib/rules.mjs'
import { cli, REPO, sandbox } from './helpers.mjs'

const RULE = `---
id: go/sample-rule
title: "A sample rule is one sentence."
severity: high
applies: "*.go"
source: "Go docs"
url: https://go.dev/doc/
---

## Why

Because.

## Fix

Do it.

## Examples

\`\`\`go
// bad
x()
// good
y()
\`\`\`
`

const REVIEWED = RULE.replace('applies: "*.go"', 'applies: "*.go"\nreview-only: "The bad case is a missing call."')

const loadRuleText = (text) => {
  const box = sandbox()
  try {
    writeRule(box.project, 'rules/go/sample-rule/rule.md', text)
    return loadRules(box.project)[0]
  } finally {
    box.cleanup()
  }
}

const writeRule = (root, rel, text) => {
  mkdirSync(path.dirname(path.join(root, rel)), { recursive: true })
  writeFileSync(path.join(root, rel), text)
}

describe('rule dictionary', () => {
  it('ships valid rules for every technology area, indexed in rules.json', () => {
    const rules = loadRules(REPO)
    assert.ok(rules.length >= 30)
    assert.deepEqual(
      rules.flatMap((r) => ruleProblems(r)),
      []
    )
    const index = readRulesIndex(REPO)
    for (const t of ['node', 'php', 'python', 'go', 'java', 'database', 'mobile', 'docker', 'ci', 'infra', 'data'])
      assert.ok(index.technologies[t]?.length, `no rules for ${t}`)
    for (const t of ['security', 'testing', 'docs']) assert.ok(index.technologies[t]?.length, `no rules for ${t}`)
    assert.equal(readRulesIndex(REPO).count, rules.length)
  })

  it('names each problem of a malformed rule', () => {
    const box = sandbox()
    try {
      const root = box.project
      writeRule(
        root,
        'rules/go/bad-rule/rule.md',
        RULE.replace('go/sample-rule', 'go/other')
          .replace('"A sample rule is one sentence."', '"two sentences. Here"')
          .replace('severity: high', 'severity: serious')
          .replace('url: https://go.dev/doc/', 'url: go.dev')
          .replace('// good', '// fine')
          .replace('## Fix', '## Fixes')
      )
      const problems = ruleProblems(loadRules(root)[0], new Set()).join('\n')
      for (const want of [
        'id must be "go/bad-rule"',
        'one sentence',
        'severity must be',
        'url must be',
        'Fix is missing'
      ])
        assert.ok(problems.includes(want), `missing: ${want}\n${problems}`)
      assert.match(problems, /a bad and a good case/)
    } finally {
      box.cleanup()
    }
  })

  it('reports a missing or stale rules.json and a duplicate-free valid set', () => {
    const box = sandbox()
    try {
      const root = box.project
      writeRule(root, 'rules/go/sample-rule/rule.md', REVIEWED)
      assert.match(rulesProblems(root, new Set()).errors.join(), /rules.json is missing/)
      writeFileSync(path.join(root, 'rules.json'), '{}\n')
      assert.match(rulesProblems(root, new Set()).errors.join(), /rules.json is out of date/)
      writeFileSync(path.join(root, 'rules.json'), serializeRules(rulesIndex(loadRules(root))))
      assert.match(rulesProblems(root, new Set()).errors.join(), /rules\.md is missing/)
      writeRule(root, '.docs/reference/rules.md', rulesPage(loadRules(root)))
      assert.deepEqual(rulesProblems(root, new Set()).errors, [])
      writeRule(root, 'rules/go/sample-rule/rule.md', REVIEWED.replace('severity: high', 'severity: high\nskill: nope'))
      assert.match(rulesProblems(root, new Set(['review'])).errors.join(), /skill "nope" does not exist/)
    } finally {
      box.cleanup()
    }
  })

  it('matches files like .gitignore patterns', () => {
    assert.ok(appliesTo(['Dockerfile'], 'services/api/Dockerfile'))
    assert.ok(appliesTo(['*.py'], 'app/models.py'))
    assert.ok(appliesTo(['.github/workflows/*.yml'], '.github/workflows/ci.yml'))
    assert.ok(!appliesTo(['.github/workflows/*.yml'], 'docs/.github/workflows/x/ci.yml'))
    assert.ok(appliesTo(['**/migrations/**'], 'shop/migrations/0002_order.py'))
    assert.ok(!appliesTo(['*.go'], 'main.go.txt'))
  })

  it('picks rules by technology, files and severity, most severe first', () => {
    const index = readRulesIndex(REPO)
    const picked = selectRules(index, { files: ['Dockerfile'], severity: 'high' })
    assert.ok(picked.some((r) => r.id === 'docker/non-root-user'))
    assert.ok(!picked.some((r) => r.id === 'docker/pin-base-image'), 'medium is below the floor')
    assert.ok(!picked.some((r) => r.id.startsWith('python/')))
    assert.equal(picked[0].severity, 'critical')
    assert.ok(selectRules(index, { tech: ['go'] }).every((r) => r.id.startsWith('go/')))
    assert.throws(() => selectRules(index, { tech: ['cobol'] }), /no rules for cobol/)
    assert.throws(() => selectRules(index, { severity: 'serious' }), /--severity/)
  })

  it('prints one line per rule with its source', () => {
    const r = cli(['rules', '--tech', 'docker', '--files', 'Dockerfile'])
    assert.equal(r.code, 0, r.stderr)
    assert.match(r.stdout, /^docker\/secrets-not-in-build-args \(critical\): .+ https:\/\/docs\.docker\.com\//m)
    const json = JSON.parse(cli(['rules', '--files', 'cart_test.go', '--json']).stdout)
    assert.ok(json.length && json.every((x) => x.url.startsWith('https://')))
  })

  it('holds the framework-guide rules with their versions and writes them into the skill as one line each', () => {
    const rules = loadRules(REPO).filter((r) => r.data?.skill === 'framework-guide')
    assert.equal(rules.length, 90)
    assert.ok(
      rules.every((r) => /^\d+(\.\d+)*\+$/.test(r.data.versions)),
      'every framework rule names its versions'
    )
    const files = skillReferences(loadRules(REPO))
    const techs = [
      'angular',
      'astro',
      'django',
      'dotnet',
      'electron',
      'express',
      'flutter',
      'hono',
      'kubernetes',
      'laravel',
      'nextjs',
      'pg-boss',
      'php',
      'postgres',
      'pydantic',
      'rails',
      'react',
      'spring',
      'sqlalchemy',
      'tailwind',
      'vue'
    ]
    for (const t of techs) {
      const rel = `skills/framework-guide/reference/${t}.md`
      assert.equal(readFileSync(path.join(REPO, rel), 'utf8'), files.get(rel), `${rel} is generated`)
    }
    assert.match(
      files.get('skills/framework-guide/reference/nextjs.md'),
      /^- \*\*nextjs\/async-request-apis\*\* \(high, 15\+\): .+ Fix: .+ \[source\]\(https:\/\/nextjs\.org\/.+\)$/m
    )
    const box = sandbox()
    try {
      writeRule(
        box.project,
        'rules/go/sample-rule/rule.md',
        RULE.replace('severity: high', 'severity: high\nversions: "1.22"')
      )
      assert.match(ruleProblems(loadRules(box.project)[0]).join(), /versions must look like/)
    } finally {
      box.cleanup()
    }
  })
})

describe('rule checks', () => {
  it('ships a pattern check on most rules, each matching its bad example and not its good one', () => {
    const index = readRulesIndex(REPO)
    const checked = Object.values(index.technologies)
      .flat()
      .filter((r) => r.check)
    assert.ok(checked.length >= 55, `${checked.length} rules have a check`)
    for (const r of checked) assert.equal(checkPatternProblem(r.check), null, r.id)
    assert.ok(checked.some((r) => r.checkIf))
  })

  it('gives every rule without a check a one-sentence review-only reason, never both', () => {
    const all = Object.values(readRulesIndex(REPO).technologies).flat()
    assert.deepEqual(
      all.filter((r) => !r.check === !r.reviewOnly).map((r) => r.id),
      []
    )
    const rule = (extra) => ruleProblems(loadRuleText(RULE.replace('applies: "*.go"', `applies: "*.go"\n${extra}`)))
    assert.match(ruleProblems(loadRuleText(RULE)).join(), /needs a check or a review-only reason/)
    assert.deepEqual(ruleProblems(loadRuleText(REVIEWED)), [])
    assert.match(rule('review-only: "missing"').join(), /review-only must be one sentence/)
    assert.match(rule('check: \'\\bx\\(\'\nreview-only: "No."').join(), /both a check and a review-only/)
  })

  it('finds the new line patterns in real code and leaves the fixed code alone', () => {
    const box = sandbox()
    try {
      const p = box.project
      const files = {
        '.github/workflows/ci.yml': '- run: echo ${{ github.event.issue.title }}\n- run: echo ${{ github.sha }}\n',
        'server.js':
          "import express from 'express'\napp.get('/', async (q, s, next) => { try { s.json(await f()) } catch (err) { next(err) } })\n",
        'store.go':
          'func Load(id int64, ctx context.Context) error\nreturn fmt.Errorf("load: %v", err)\nfunc Save(ctx context.Context, id int64) error\nreturn fmt.Errorf("save %d: %w", id, err)\n',
        'middleware.ts': 'export async function middleware(request) {}\n',
        'users.php': '<?php\n$db->query("SELECT * FROM t WHERE id = \'" . $id . "\'");\n$db->query(\'SELECT 1\');\n',
        'models.py':
          'from pydantic import BaseModel\nclass User(BaseModel):\n    class Config:\n        orm_mode = True\n',
        'run.py': 'import subprocess\nsubprocess.run(cmd, shell=True)\nsubprocess.run(["ls"], shell=False)\n',
        'auth.py': 'import hashlib\ndigest = hashlib.sha256(password.encode())\nh = bcrypt.hash(password, 10)\n',
        'postcss.config.js': "module.exports = { plugins: { tailwindcss: {}, '@tailwindcss/postcss': {} } }\n",
        'package.json': JSON.stringify({ dependencies: { next: '^16.0.0', express: '^5.1.0', tailwindcss: '^4.1.0' } }),
        'requirements.txt': 'pydantic>=2\n'
      }
      for (const [rel, text] of Object.entries(files)) writeRule(p, rel, text)
      const found = checkProject(readRulesIndex(REPO), p).findings.map((f) => `${f.file}:${f.line} ${f.id}`)
      assert.deepEqual(found, [
        '.github/workflows/ci.yml:1 ci/no-untrusted-input-in-run',
        'auth.py:2 security/password-hashing',
        'middleware.ts:1 nextjs/proxy-file',
        'models.py:3 pydantic/model-config',
        'postcss.config.js:1 tailwind/postcss-plugin',
        'run.py:2 python/subprocess-no-shell',
        'server.js:2 express/async-errors',
        'store.go:1 go/context-first-parameter',
        'store.go:2 go/wrap-errors',
        'users.php:2 php/prepared-statements'
      ])
    } finally {
      box.cleanup()
    }
  })

  it('refuses long, invalid and slow patterns and checks that do not fit the examples', () => {
    assert.match(checkPatternProblem('a'.repeat(201)), /longer than 200/)
    assert.match(checkPatternProblem('(a'), /not a valid/)
    assert.match(checkPatternProblem('(a+)+b'), /nests a quantifier/)
    assert.match(checkPatternProblem('(a)\\1'), /backreference/)
    assert.equal(checkPatternProblem('\\bx\\(\\)'), null)
    const rule = (extra) => ({ ...loadRuleText(RULE.replace('applies: "*.go"', `applies: "*.go"\n${extra}`)) })
    assert.deepEqual(ruleProblems(rule("check: '\\bx\\('")), [])
    assert.match(ruleProblems(rule("check: 'zzz'")).join(), /matches no line of the bad example/)
    assert.match(ruleProblems(rule("check: '\\b[xy]\\('")).join(), /matches a line of the good example/)
    assert.match(ruleProblems(rule("check-if: 'x'")).join(), /check-if needs a check/)
    assert.match(ruleProblems(rule("check: 'x'\ncheck-if: '(a+)+'")).join(), /check-if: nests a quantifier/)
  })

  it('reports each finding with the file, the line, the rule id and the source, only where check-if fits', () => {
    const box = sandbox()
    try {
      const p = box.project
      writeRule(p, 'src/app.js', "import express from 'express'\nconst app = express()\napp.del('/x', h)\n")
      writeRule(p, 'src/hono.js', "app.del('/x', h)\n")
      writeRule(p, 'node_modules/pkg/index.js', "import express from 'express'\napp.del('/x', h)\n")
      writeRule(p, 'k8s/deploy.yaml', 'apiVersion: policy/v1beta1\nkind: PodDisruptionBudget\n')
      writeRule(p, 'package.json', JSON.stringify({ dependencies: { express: '^5.1.0' } }))
      const result = checkProject(readRulesIndex(REPO), p)
      assert.deepEqual(
        result.findings.map((f) => `${f.file}:${f.line} ${f.id}`),
        ['k8s/deploy.yaml:1 kubernetes/removed-apis', 'src/app.js:3 express/removed-methods']
      )
      assert.match(result.findings[0].url, /^https:\/\/kubernetes\.io\//)
      assert.match(
        formatFindings(result),
        /^k8s\/deploy\.yaml:1 kubernetes\/removed-apis \(critical, 1\.25\+\): .+ https:\/\//m
      )
      assert.equal(
        checkProject(readRulesIndex(REPO), p, { files: ['../outside.js', 'src/hono.js'] }).findings.length,
        0
      )
      const run = cli(['rules', '--check', '--project', p, '--tech', 'kubernetes', '--json'])
      assert.equal(run.code, 1)
      assert.deepEqual(
        JSON.parse(run.stdout).findings.map((f) => f.id),
        ['kubernetes/removed-apis']
      )
      const clean = cli(['rules', '--check', '--project', p, '--files', 'src/hono.js'])
      assert.equal(clean.code, 0)
      assert.match(clean.stdout, /^0 finding\(s\) in 1 file\(s\), \d+ rule\(s\) with a check\.$/m)
      assert.match(
        clean.stdout,
        /^\d+ rule\(s\) are review-only \(no sound line pattern\): list them with `agent-skills rules`\.$/m
      )
      const ops = JSON.parse(cli(['rules', '--check', '--project', p, '--tech', 'kubernetes', '--json']).stdout)
      assert.equal(ops.reviewOnly, 3)
    } finally {
      box.cleanup()
    }
  })
})

describe('findings left out by .skribly/rules.json', () => {
  const setUp = (p, config) => {
    writeRule(p, 'package.json', JSON.stringify({ dependencies: { express: '^5.1.0' } }))
    writeRule(p, 'src/app.js', "import express from 'express'\napp.del('/x', h)\n")
    writeRule(p, 'test/fixtures/bad.js', "import express from 'express'\napp.del('/y', h)\n")
    writeRule(p, 'k8s/deploy.yaml', 'apiVersion: policy/v1beta1\nkind: PodDisruptionBudget\n')
    if (config !== undefined)
      writeRule(p, '.skribly/rules.json', typeof config === 'string' ? config : JSON.stringify(config))
  }
  const ids = (result) => result.findings.map((f) => `${f.file}:${f.line} ${f.id}`)

  it('leaves out a folder, a pattern and a pattern limited to some rules, and counts what it left out', () => {
    const box = sandbox()
    try {
      const p = box.project
      setUp(p, { ignore: ['test/fixtures/', { files: '*.yaml', rules: ['kubernetes/removed-apis'] }] })
      const result = checkProject(readRulesIndex(REPO), p)
      assert.deepEqual(ids(result), ['src/app.js:2 express/removed-methods'])
      assert.equal(result.ignored, 2)
      assert.match(formatFindings(result), /^2 finding\(s\) left out by \.skribly\/rules\.json\.$/m)
      writeRule(
        p,
        '.skribly/rules.json',
        JSON.stringify({ ignore: [{ files: '*.yaml', rules: ['docker/non-root-user'] }] })
      )
      assert.deepEqual(ids(checkProject(readRulesIndex(REPO), p)), [
        'k8s/deploy.yaml:1 kubernetes/removed-apis',
        'src/app.js:2 express/removed-methods',
        'test/fixtures/bad.js:2 express/removed-methods'
      ])
      const run = cli(['rules', '--check', '--project', p, '--files', 'test/fixtures/bad.js', '--json'])
      assert.equal(run.code, 1)
      writeRule(p, '.skribly/rules.json', JSON.stringify({ ignore: ['src/*.js', 'test/**/bad.js', 'k8s/'] }))
      const clean = cli(['rules', '--check', '--project', p])
      assert.equal(clean.code, 0, clean.out)
      assert.match(clean.stdout, /^3 finding\(s\) left out by \.skribly\/rules\.json\.$/m)
    } finally {
      box.cleanup()
    }
  })

  it('refuses an unknown rule id, a malformed entry and broken JSON', () => {
    const box = sandbox()
    try {
      const p = box.project
      setUp(p, { ignore: [{ files: 'src/', rules: ['express/no-such-rule'] }] })
      assert.throws(() => checkProject(readRulesIndex(REPO), p), /names unknown rule\(s\): express\/no-such-rule/)
      for (const bad of [{ ignore: 'src/' }, { ignore: [{ files: 'src/' }] }, { ignore: [''] }, { ignore: [3] }])
        assert.throws(() => readRulesConfig(writeConfig(p, bad)), /"ignore" is a list of path patterns/)
      writeRule(p, '.skribly/rules.json', '{ ignore: ')
      const run = cli(['rules', '--check', '--project', p])
      assert.notEqual(run.code, 0)
      assert.match(run.out, /\.skribly\/rules\.json is not valid JSON/)
      assert.doesNotMatch(run.out, /at .+\.mjs:\d+/)
    } finally {
      box.cleanup()
    }
  })

  const writeConfig = (p, config) => {
    writeRule(p, '.skribly/rules.json', JSON.stringify(config))
    return p
  }
})

describe('rule checks fit the project', () => {
  const ANGULAR_TEMPLATE = '<p>{{ price | currency }}</p>\n'
  const ANGULAR_COMPONENT = "@Component({ standalone: true, template: '<p>{{ price | currency }}</p>' })\n"

  it('runs only the technologies of the project and the stack-free groups without --tech', () => {
    const box = sandbox()
    try {
      const p = box.project
      writeRule(p, 'package.json', JSON.stringify({ dependencies: { '@angular/core': '^16.2.0' } }))
      writeRule(p, 'src/app/price.component.html', ANGULAR_TEMPLATE)
      writeRule(p, 'src/app/price.component.ts', ANGULAR_COMPONENT)
      writeRule(p, 'src/main.tsx', 'ReactDOM.render(<App />, root)\n')
      writeRule(p, '.github/workflows/ci.yml', '- run: echo ${{ github.event.issue.title }}\n')
      const result = checkProject(readRulesIndex(REPO), p)
      const ids = result.findings.map((f) => f.id)
      assert.ok(!ids.some((id) => /^(react|vue|nextjs|tailwind)\//.test(id)), ids.join())
      assert.ok(ids.includes('ci/no-untrusted-input-in-run'))
      assert.ok(result.skipped.some((s) => s.reason === 'not-in-project' && s.tech === 'react'))
      assert.ok(!result.skipped.some((s) => STACK_FREE.includes(s.tech) && s.reason === 'not-in-project'))
      assert.equal(result.detected.angular, null)
      assert.match(
        formatFindings(result),
        /^Skipped \d+ rule\(s\) for technologies not found in the project \(.*react.*\): pass --tech to run them\.$/m
      )
      const forced = checkProject(readRulesIndex(REPO), p, { tech: ['react'] })
      assert.deepEqual(
        forced.findings.map((f) => f.id),
        ['react/create-root']
      )
    } finally {
      box.cleanup()
    }
  })

  it('detects Hono, Astro, Drizzle, pg-boss, Electron and PostgreSQL and runs their checks', () => {
    const box = sandbox()
    try {
      const p = box.project
      const deps = { hono: '4.13.0', astro: '7.4.0', 'drizzle-orm': '0.45.0', 'pg-boss': '12.0.0', electron: '45.0.0' }
      writeRule(p, 'package.json', JSON.stringify({ dependencies: { ...deps, pg: '^8.16.0' } }))
      writeRule(p, 'src/main.ts', 'new BrowserWindow({ webPreferences: { nodeIntegration: true } })\n')
      writeRule(
        p,
        'src/worker.ts',
        "import { PgBoss } from 'pg-boss'\nawait boss.work('mail', async (job) => send(job.data))\n"
      )
      writeRule(p, 'src/query.ts', "import { sql } from 'drizzle-orm'\nsql.raw(`select * from t where id = ${id}`)\n")
      writeRule(p, 'src/pages/index.astro', "---\nimport { db } from 'astro:db'\n---\n")
      writeRule(p, 'db/schema.sql', 'total numeric GENERATED ALWAYS AS (price * qty),\n')
      const result = checkProject(readRulesIndex(REPO), p)
      for (const tech of ['hono', 'astro', 'drizzle', 'pg-boss', 'electron', 'postgres'])
        assert.ok(tech in result.detected, tech)
      assert.equal(result.detected.postgres, null)
      const ids = result.findings.map((f) => f.id)
      for (const id of [
        'electron/renderer-isolation',
        'pg-boss/handler-array',
        'drizzle/sql-raw-values',
        'astro/no-astro-db',
        'postgres/generated-column-kind'
      ])
        assert.ok(ids.includes(id), `${id} in ${ids.join()}`)
    } finally {
      box.cleanup()
    }
  })

  it('skips a rule for a newer version than the installed or locked one and keeps it when the version is unknown', () => {
    const box = sandbox()
    try {
      const p = box.project
      writeRule(p, 'package.json', JSON.stringify({ dependencies: { '@angular/core': '^18.2.0' } }))
      writeRule(p, 'node_modules/@angular/core/package.json', JSON.stringify({ version: '18.2.13' }))
      writeRule(p, 'src/app/price.component.ts', ANGULAR_COMPONENT)
      const old = checkProject(readRulesIndex(REPO), p)
      assert.ok(!old.findings.some((f) => f.id === 'angular/standalone-default'))
      assert.equal(old.detected.angular, '18.2.13')
      assert.ok(old.skipped.some((s) => s.id === 'angular/standalone-default' && s.reason === 'version'))
      assert.match(
        formatFindings(old),
        /^Skipped \d+ rule\(s\) for a newer version than the one installed \(angular 18\.2\.13\)\.$/m
      )
      writeRule(p, 'node_modules/@angular/core/package.json', JSON.stringify({ version: '19.0.0' }))
      assert.ok(checkProject(readRulesIndex(REPO), p).findings.some((f) => f.id === 'angular/standalone-default'))
      writeRule(p, 'node_modules/@angular/core/package.json', '{}')
      const unknown = checkProject(readRulesIndex(REPO), p)
      assert.equal(unknown.detected.angular, null)
      assert.ok(unknown.findings.some((f) => f.id === 'angular/standalone-default'))
      const run = cli(['rules', '--check', '--project', p, '--json'])
      assert.equal(run.code, 1)
      assert.ok(Array.isArray(JSON.parse(run.stdout).skipped))
    } finally {
      box.cleanup()
    }
  })

  it('reads the version of each ecosystem and of every package folder', () => {
    const box = sandbox()
    try {
      const p = box.project
      writeRule(p, 'web/package.json', JSON.stringify({ dependencies: { react: '18.3.1' } }))
      writeRule(p, 'web/src/main.tsx', 'ReactDOM.render(<App />, root)\n')
      writeRule(p, 'api/requirements.txt', 'django==4.2.11\n')
      writeRule(p, 'api/settings.py', 'USE_L10N = True\n')
      writeRule(p, 'Api.csproj', '<TargetFramework>net48</TargetFramework>\n')
      writeRule(p, 'Api.cs', 'public async void Handle() {}\n')
      const result = checkProject(readRulesIndex(REPO), p)
      assert.deepEqual(
        { react: result.detected.react, django: result.detected.django, dotnet: result.detected.dotnet },
        { react: '18.3.1', django: '4.2.11', dotnet: '4.8' }
      )
      assert.deepEqual(result.findings, [])
      writeRule(p, 'web/package.json', JSON.stringify({ dependencies: { react: '^18.3.1' } }))
      assert.deepEqual(
        checkProject(readRulesIndex(REPO), p).findings.map((f) => f.id),
        ['react/create-root']
      )
      assert.equal(dotnetVersion('<TargetFrameworks>net48;net8.0</TargetFrameworks>'), '8.0')
      assert.equal(dotnetVersion('<TargetFramework>netstandard2.0</TargetFramework>'), null)
      assert.ok(compareVersions('17.0.5', '17.1+') < 0)
      assert.equal(compareVersions('17.1.0', '17.1+'), 0)
    } finally {
      box.cleanup()
    }
  })

  it('orders a prerelease before its release', () => {
    assert.ok(compareVersions('2.0.0-rc.1', '2.0.0') < 0)
    assert.ok(compareVersions('2.0.0', '2.0.0-beta.2') > 0)
    assert.ok(compareVersions('2.0.0-rc.1', '1.9.9') > 0)
    assert.equal(compareVersions('2.0.0+build.5', '2.0.0'), 0)
    assert.equal(compareVersions('1.2.3-4', '1.2.3-4'), 0)
  })

  it('leaves Angular pipes to Angular: vue/no-filters reads only Vue files', () => {
    const box = sandbox()
    try {
      const p = box.project
      writeRule(p, 'package.json', JSON.stringify({ dependencies: { vue: '^3.5.0', '@angular/core': '^19.0.0' } }))
      writeRule(p, 'src/app/price.component.html', ANGULAR_TEMPLATE)
      writeRule(p, 'src/app/price.component.ts', ANGULAR_COMPONENT.replace('standalone: true, ', ''))
      writeRule(p, 'src/Price.vue', '<template>\n  <p>{{ price | currency }}</p>\n</template>\n')
      assert.deepEqual(
        checkProject(readRulesIndex(REPO), p, { tech: ['vue'] }).findings.map((f) => `${f.file} ${f.id}`),
        ['src/Price.vue vue/no-filters']
      )
    } finally {
      box.cleanup()
    }
  })

  it('flags a fast hash of a password in code and leaves scrypt, PBKDF2 and Markdown alone', () => {
    const box = sandbox()
    try {
      const p = box.project
      writeRule(
        p,
        'auth.py',
        [
          'import hashlib',
          'a = hashlib.sha256(password.encode())',
          'b = hashlib.new("md5", password.encode())',
          'c = hashlib.scrypt(password.encode(), salt=salt, n=2**14, r=8, p=1)',
          "d = hashlib.pbkdf2_hmac('sha256', password.encode(), salt, 600_000)",
          ''
        ].join('\n')
      )
      writeRule(p, 'login.php', '<?php\n$h = md5($password);\n$h = password_hash($password, PASSWORD_ARGON2ID);\n')
      writeRule(p, 'README.md', 'Never write `hashlib.sha256(password)`.\n')
      assert.deepEqual(
        checkProject(readRulesIndex(REPO), p, { tech: ['security'] }).findings.map((f) => `${f.file}:${f.line}`),
        ['auth.py:2', 'auth.py:3', 'login.php:2']
      )
    } finally {
      box.cleanup()
    }
  })
})

describe('rule dictionary page', () => {
  it('lists every rule once in a table of its technology, links its file and source, and is up to date', () => {
    const rules = loadRules(REPO)
    const page = rulesPage(rules)
    assert.equal(readFileSync(path.join(REPO, '.docs/reference/rules.md'), 'utf8'), page)
    for (const r of rules) assert.equal(page.split(`[\`${r.data.id}\`](../../${r.rel})`).length, 2, r.data.id)
    assert.match(page, /^## Kubernetes\n\n\| Rule \| Severity \| Versions \| Check \| Source \|$/m)
    const piped = { ...rules[0], data: { ...rules[0].data, title: 'A | B.' } }
    assert.match(rulesPage([piped]), /A \\\| B\./)
  })
})
