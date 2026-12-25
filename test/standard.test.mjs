/*
 * Tests of the standard skill script: a sandbox repository with small fake .tools scripts proves each line of the
 * report, the three exit codes, --json, --docs-only for a repository without package.json, --links always, a missing
 * tool reported as a failure (skipped only for sync-todos), a broken link caught, a --build folder outside the project refused, output cut to 20 lines, the checks of its own, the CLI check
 * of the per-agent files, and that a run writes nothing.
 */

import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { describe, it } from 'node:test'
import { buildFolder, cutOutput, findCli, parseArgs, UsageError } from '../skills/standard/scripts/standard.mjs'
import { cli, REPO, sandbox } from './helpers.mjs'

const SCRIPT = path.join(REPO, 'skills', 'standard', 'scripts', 'standard.mjs')

const put = (box, rel, body = '') => {
  mkdirSync(path.dirname(path.join(box.project, rel)), { recursive: true })
  writeFileSync(path.join(box.project, rel), body)
}
const fake = (box, name, { code = 0, text = '' } = {}) =>
  put(
    box,
    `.tools/${name}`,
    `process.stdout.write(${JSON.stringify(text)} + '\\n' + JSON.stringify(process.argv.slice(2)) + '\\n')\nprocess.exitCode = ${code}\n`
  )
const synced = (box) =>
  put(box, '.tools/synced-from.json', JSON.stringify({ source: 'skribly/core', commit: '83df6c70d04b1c12' }))
const run = (box, ...args) => {
  const r = spawnSync(process.execPath, [SCRIPT, '--project', box.project, ...args], { env: box.env, encoding: 'utf8' })
  return { code: r.status, out: r.stdout, err: r.stderr }
}
const lineOf = (out, name) => out.split('\n').find((l) => l.startsWith(name))
const tree = (dir) => {
  const found = {}
  const walk = (d) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name)
      if (e.isDirectory()) walk(p)
      else found[path.relative(dir, p)] = createHash('sha256').update(readFileSync(p)).digest('hex') + statSync(p).size
    }
  }
  walk(dir)
  return found
}

describe('standard script', () => {
  it('reports ok, fail and skipped per check and exits 0 or 1', () => {
    const box = sandbox()
    try {
      put(box, 'package.json', '{"name":"x"}')
      synced(box)
      fake(box, 'check-standard.mjs')
      fake(box, 'check-headers.mjs', { code: 1, text: 'src/a.mjs' })
      const r = run(box)
      assert.equal(r.code, 1)
      assert.match(lineOf(r.out, 'check-standard.mjs'), /^check-standard\.mjs\s+ok/)
      assert.match(lineOf(r.out, 'check-headers.mjs'), /^check-headers\.mjs\s+fail$/)
      assert.match(lineOf(r.out, 'check-licenses.mjs'), /^check-licenses\.mjs\s+fail$/)
      assert.match(r.out, /-- check-licenses\.mjs\n {3}missing from \.tools\/: sync it from skribly\/core/)
      assert.match(lineOf(r.out, 'sync-todos.mjs'), /skipped: \.tools\/sync-todos\.mjs is not in this repository/)
      assert.match(r.out, /-- check-headers\.mjs \(exit 1\)\n {3}src\/a\.mjs/)
      assert.match(r.out, /standard: 3 ok, \d+ failed, \d+ skipped$/m)
      fake(box, 'check-headers.mjs')
      fake(box, 'check-licenses.mjs')
      fake(box, 'check-build.mjs')
      fake(box, 'check-wording.mjs')
      put(box, '.tools/wording.json', '{}')
      const again = run(box)
      assert.equal(again.code, 0, again.out)
      assert.match(again.out, /standard: \d+ ok, 0 failed, \d+ skipped$/m)
    } finally {
      box.cleanup()
    }
  })

  it('chooses --docs-only when there is no package.json and skips the licence check', () => {
    const box = sandbox()
    try {
      fake(box, 'check-standard.mjs')
      fake(box, 'check-licenses.mjs')
      let r = run(box, '--json')
      let report = JSON.parse(r.out)
      const std = report.checks.find((c) => c.name === 'check-standard.mjs')
      assert.equal(std.detail, 'docs only')
      assert.deepEqual(
        report.checks.find((c) => c.name === 'check-licenses.mjs'),
        { name: 'check-licenses.mjs', status: 'skipped', reason: 'no package.json' }
      )
      put(box, 'package.json', '{"name":"x"}')
      report = JSON.parse(run(box, '--json').out)
      assert.equal(report.checks.find((c) => c.name === 'check-standard.mjs').detail, 'code repository')
      assert.equal(report.checks.find((c) => c.name === 'check-licenses.mjs').status, 'ok')
    } finally {
      box.cleanup()
    }
  })

  it('passes --links always and --docs-only only without a package.json', () => {
    const box = sandbox()
    try {
      put(
        box,
        '.tools/check-standard.mjs',
        "import { writeFileSync } from 'node:fs'\nwriteFileSync('seen.json', JSON.stringify(process.argv.slice(2)))\nprocess.exitCode = 1\n"
      )
      const r = run(box)
      assert.equal(r.code, 1)
      assert.deepEqual(JSON.parse(readFileSync(path.join(box.project, 'seen.json'), 'utf8')), [
        '--docs-only',
        '--links'
      ])
      put(box, 'package.json', '{"name":"x"}')
      run(box)
      assert.deepEqual(JSON.parse(readFileSync(path.join(box.project, 'seen.json'), 'utf8')), ['--links'])
    } finally {
      box.cleanup()
    }
  })

  it('prints --json with the same checks and exits 1 on a failure', () => {
    const box = sandbox()
    try {
      synced(box)
      fake(box, 'check-standard.mjs', { code: 1, text: 'standard: missing file: SECURITY.md' })
      const r = run(box, '--json')
      assert.equal(r.code, 1)
      const report = JSON.parse(r.out)
      assert.equal(report.onStandard, true)
      const failed = report.checks.find((c) => c.status === 'fail' && c.name === 'check-standard.mjs')
      assert.equal(failed.name, 'check-standard.mjs')
      assert.equal(failed.exit, 1)
      assert.equal(failed.output[0], 'standard: missing file: SECURITY.md')
    } finally {
      box.cleanup()
    }
  })

  it('cuts a tool that prints 500 lines to 20', () => {
    const box = sandbox()
    try {
      put(
        box,
        '.tools/check-headers.mjs',
        "for (let i = 1; i <= 500; i++) console.log('line ' + i)\nprocess.exitCode = 1\n"
      )
      const r = run(box)
      assert.equal(r.code, 1)
      assert.match(r.out, /^ {3}line 20$/m)
      assert.doesNotMatch(r.out, /line 21$/m)
      assert.match(r.out, /\(480 more lines not shown/)
      const failed = JSON.parse(run(box, '--json').out).checks.find((c) => c.name === 'check-headers.mjs')
      assert.equal(failed.output.length, 20)
      assert.equal(failed.moreLines, 480)
      assert.deepEqual(cutOutput(['a']), { shown: ['a'], more: 0 })
    } finally {
      box.cleanup()
    }
  })

  it('runs check-build and check-wording on the build folders that exist, wording only with its list', () => {
    const box = sandbox()
    try {
      fake(box, 'check-build.mjs')
      fake(box, 'check-wording.mjs')
      let report = JSON.parse(run(box, '--json').out)
      assert.deepEqual(
        report.checks.filter((c) => /build|wording/.test(c.name)).map((c) => [c.status, c.reason]),
        [
          ['skipped', 'nothing built'],
          ['fail', undefined]
        ]
      )
      put(box, 'dist/index.html', '<p>x</p>')
      put(box, 'site/dist/index.html', '<p>x</p>')
      report = JSON.parse(run(box, '--json').out)
      const build = report.checks.find((c) => c.name === 'check-build.mjs')
      assert.equal(build.status, 'ok')
      assert.equal(build.detail, 'dist, site/dist')
      assert.match(
        report.checks.find((c) => c.name === 'check-wording.mjs').output[0],
        /^wording\.json missing from \.tools\//
      )
      put(box, '.tools/wording.json', '{}')
      report = JSON.parse(run(box, '--json').out)
      assert.equal(report.checks.find((c) => c.name === 'check-wording.mjs').status, 'ok')
      report = JSON.parse(run(box, '--json', '--build', 'out/renderer').out)
      assert.equal(report.checks.find((c) => c.name === 'check-build.mjs').reason, 'nothing built')
      put(box, 'out/renderer/main.js', 'x')
      report = JSON.parse(run(box, '--json', '--build', 'out/renderer').out)
      assert.equal(report.checks.find((c) => c.name === 'check-build.mjs').detail, 'out/renderer')
      put(box, '.next/static/chunks/app.js', 'x')
      report = JSON.parse(run(box, '--json').out)
      assert.equal(
        report.checks.find((c) => c.name === 'check-build.mjs').detail,
        'dist, site/dist, out/renderer, .next/static'
      )
    } finally {
      box.cleanup()
    }
  })

  it('fails, with exit 1, when a tool that core ships is missing from .tools, and skips only sync-todos', () => {
    const box = sandbox()
    try {
      put(box, 'package.json', '{"name":"x"}')
      put(box, '.tools/wording.json', '{}')
      put(box, 'dist/index.html', '<p>x</p>')
      synced(box)
      const names = ['check-standard', 'check-headers', 'check-licenses', 'check-build', 'check-wording']
      for (const n of names) fake(box, `${n}.mjs`)
      const first = run(box)
      assert.equal(first.code, 0, first.out)
      for (const n of names) {
        rmSync(path.join(box.project, '.tools', `${n}.mjs`))
        const r = run(box)
        assert.equal(r.code, 1, `${n}: ${r.out}`)
        assert.match(lineOf(r.out, `${n}.mjs`), /fail$/)
        assert.match(r.out, /missing from \.tools\/: sync it from skribly\/core/)
        fake(box, `${n}.mjs`)
      }
      const todos = JSON.parse(run(box, '--json').out).checks.find((c) => c.name === 'sync-todos.mjs')
      assert.equal(todos.status, 'skipped')
    } finally {
      box.cleanup()
    }
  })

  it('reports a broken Markdown link, because check-standard runs with --links', () => {
    const box = sandbox()
    try {
      put(
        box,
        '.tools/check-standard.mjs',
        "import { readFileSync } from 'node:fs'\nconst bad = process.argv.includes('--links') && /nope-missing/.test(readFileSync('README.md', 'utf8'))\nif (bad) console.log('broken link in README.md')\nprocess.exitCode = bad ? 1 : 0\n"
      )
      put(box, 'README.md', '# x\n')
      assert.equal(JSON.parse(run(box, '--json').out).checks[0].status, 'ok')
      put(box, 'README.md', '# x\n\n[x](./nope-missing.md)\n')
      const r = run(box)
      assert.equal(r.code, 1)
      assert.match(r.out, /broken link in README\.md/)
    } finally {
      box.cleanup()
    }
  })

  it('refuses a --build folder outside the project or with an unsafe name, and wrong usage, with exit 2', () => {
    const box = sandbox()
    try {
      fake(box, 'check-standard.mjs')
      for (const bad of ['..', '../elsewhere', box.dir, '.', 'dist; touch pwned', '-rf']) {
        const r = run(box, '--build', bad)
        assert.equal(r.code, 2, `${bad}: ${r.out}${r.err}`)
        assert.match(r.err, /--build/)
      }
      assert.equal(run(box, '--nope').code, 2)
      assert.equal(run(box, '--build').code, 2)
      const missing = spawnSync(process.execPath, [SCRIPT, '--project', path.join(box.dir, 'absent')], {
        env: box.env,
        encoding: 'utf8'
      })
      assert.equal(missing.status, 2)
      assert.throws(() => buildFolder(box.project, '../x'), UsageError)
      assert.equal(buildFolder(box.project, 'dist'), 'dist')
      assert.throws(() => parseArgs(['stray']), UsageError)
    } finally {
      box.cleanup()
    }
  })

  it('says a repository without .tools is not on the standard, exits 1 and points at first-time.md', () => {
    const box = sandbox()
    try {
      const r = run(box)
      assert.equal(r.code, 1)
      assert.equal(r.out.trim().split('\n').length, 1)
      assert.match(r.out, /^not on the standard: .* has no \.tools\/ folder; read .*first-time\.md$/m)
      const report = JSON.parse(run(box, '--json').out)
      assert.equal(report.onStandard, false)
      assert.match(report.firstTime, /first-time\.md$/)
    } finally {
      box.cleanup()
    }
  })

  it('skips the wording list where the record of the tools leaves it out, and accepts the record of a public repository', () => {
    const box = sandbox()
    try {
      fake(box, 'check-build.mjs')
      fake(box, 'check-wording.mjs')
      const check = (name) => JSON.parse(run(box, '--json').out).checks.find((c) => c.name === name)
      const record = (value) => put(box, '.tools/synced-from.json', JSON.stringify(value))
      record({ public: true, repo: 'o/r', files: ['.tools/check-wording.mjs'] })
      assert.equal(check('check-wording.mjs').status, 'skipped')
      assert.equal(check('synced-from.json').status, 'ok')
      put(box, 'dist/index.html', '<p>x</p>')
      assert.equal(check('check-wording.mjs').status, 'skipped')
      record({ public: true, files: ['.tools/wording.json'] })
      assert.equal(check('check-wording.mjs').status, 'fail')
      assert.equal(check('synced-from.json').status, 'fail')
    } finally {
      box.cleanup()
    }
  })

  it('reports the source commit of the tools and fails when there is none', () => {
    const box = sandbox()
    try {
      fake(box, 'check-standard.mjs')
      const status = () => JSON.parse(run(box, '--json').out).checks.find((c) => c.name === 'synced-from.json')
      assert.equal(status().status, 'fail')
      put(box, '.tools/synced-from.json', JSON.stringify({ source: 'skribly/core', commit: 'nothex' }))
      assert.equal(status().status, 'fail')
      put(box, '.tools/synced-from.json', JSON.stringify({ source: 'skribly/core', commit: '83df6c70d04b1c12' }))
      assert.equal(status().status, 'ok')
      assert.equal(status().detail, 'skribly/core 83df6c7')
      put(box, '.tools/sync-tools.mjs', '')
      put(box, '.tools/synced-from.json', '{}')
      assert.equal(status().status, 'fail')
    } finally {
      box.cleanup()
    }
  })

  it('checks the script names where the repository has the matching tool, and the hooks path', () => {
    const box = sandbox()
    try {
      fake(box, 'check-standard.mjs')
      put(box, '.tools/hooks/pre-commit', '')
      const check = (name) => JSON.parse(run(box, '--json').out).checks.find((c) => c.name === name)
      assert.equal(check('package.json scripts').status, 'skipped')
      assert.equal(check('git core.hooksPath').reason, 'not a git repository')
      put(box, 'package.json', JSON.stringify({ name: 'x', scripts: { check: 'x' } }))
      assert.equal(check('package.json scripts').status, 'ok')
      put(
        box,
        'package.json',
        JSON.stringify({ name: 'x', scripts: { check: 'x' }, devDependencies: { astro: '1', oxlint: '1' } })
      )
      put(box, 'tsconfig.json', '{}')
      put(box, 'test/a.test.mjs', '')
      const failed = check('package.json scripts')
      assert.equal(failed.status, 'fail')
      assert.deepEqual(
        failed.output.map((l) => l.match(/"(\w+)"/)[1]),
        ['typecheck', 'lint', 'test', 'build']
      )
      put(
        box,
        'package.json',
        JSON.stringify({
          name: 'x',
          scripts: { typecheck: 'x', lint: 'x', test: 'x', build: 'x' },
          devDependencies: { astro: '1', oxlint: '1' }
        })
      )
      assert.equal(check('package.json scripts').status, 'ok')
      spawnSync('git', ['init', '-q'], { cwd: box.project, env: box.env })
      const unset = check('git core.hooksPath')
      assert.equal(unset.status, 'fail')
      assert.match(unset.output[0], /not set/)
      spawnSync('git', ['config', 'core.hooksPath', '.tools/hooks'], { cwd: box.project, env: box.env })
      assert.equal(check('git core.hooksPath').status, 'ok')
    } finally {
      box.cleanup()
    }
  })

  it('checks the per-agent files through the CLI of this package, and skips without AGENTS.md', () => {
    const box = sandbox()
    try {
      fake(box, 'check-standard.mjs')
      const check = () => JSON.parse(run(box, '--json').out).checks.find((c) => c.name === 'agent-files --check')
      assert.equal(check().reason, 'no AGENTS.md')
      put(box, 'AGENTS.md', '# x\n\nA repository.\n')
      assert.equal(check().status, 'fail')
      const made = cli(['agent-files', '--project', box.project], { env: box.env })
      assert.equal(made.code, 0, made.out)
      assert.equal(check().status, 'ok')
    } finally {
      box.cleanup()
    }
  })

  it('finds the CLI beside the script and reports not checked when it is not there', () => {
    const box = sandbox()
    try {
      assert.equal(
        findCli(box.project, path.join(REPO, 'skills', 'standard', 'scripts')),
        path.join(REPO, 'cli', 'agent-skills.mjs')
      )
      const lone = path.join(box.dir, 'home', '.claude', 'skills', 'standard', 'scripts')
      mkdirSync(lone, { recursive: true })
      assert.equal(findCli(box.project, lone), null)
      put(box, 'package.json', '{"name":"other"}')
      put(box, 'cli/agent-skills.mjs', '')
      assert.equal(findCli(box.project, lone), null)
      put(box, 'package.json', '{"name":"agent-skills"}')
      assert.equal(findCli(box.project, lone), path.join(box.project, 'cli', 'agent-skills.mjs'))
    } finally {
      box.cleanup()
    }
  })

  it('writes nothing: the tree is the same before and after a run', () => {
    const box = sandbox()
    try {
      put(box, 'package.json', '{"name":"x","scripts":{"check":"x"}}')
      put(box, 'AGENTS.md', '# x\n')
      put(box, 'dist/index.html', '<p>x</p>')
      put(box, '.tools/hooks/pre-commit', '')
      put(box, '.tools/wording.json', '{}')
      put(box, '.tools/synced-from.json', JSON.stringify({ source: 'skribly/core', commit: '83df6c70d04b' }))
      for (const n of [
        'check-standard',
        'check-headers',
        'check-licenses',
        'check-build',
        'check-wording',
        'sync-todos'
      ])
        fake(box, `${n}.mjs`)
      spawnSync('git', ['init', '-q'], { cwd: box.project, env: box.env })
      const before = tree(box.project)
      const r = run(box)
      assert.ok(r.code === 0 || r.code === 1)
      assert.deepEqual(tree(box.project), before)
    } finally {
      box.cleanup()
    }
  })
})
