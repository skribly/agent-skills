/*
 * Tests for folder names that try to smuggle a shell command into the command strings of stack.mjs and project.mjs:
 * each hostile name is left out of every command and of the written .skribly/project.json and is reported as
 * skipped, on POSIX and on Windows; a project.json written by someone else loses its unsafe commands. Also the
 * shell-free npx call of psi.mjs, the base branch checks, the path lists of related.mjs and affected-specs.mjs, the
 * default branch of the profile and the merge command of run-step.mjs. hostileFolders creates the hostile folders
 * this file system can hold; Windows refuses names with |, " or a new line.
 */

import assert from 'node:assert/strict'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { describe, it } from 'node:test'
import { commandProblem, formatResult, updateProfile } from '../shared/scripts/project.mjs'
import { branchProblem, detectStack, formatStack, unsafePath } from '../shared/scripts/stack.mjs'
import { npxCommand } from '../skills/pagespeed/scripts/psi.mjs'
import { detectBase } from '../skills/test-loop/scripts/related.mjs'
import { finishCommands } from '../skills/run-step/scripts/run-step.mjs'
import { cli, git, initRepo, REPO, sandbox } from './helpers.mjs'

const HOSTILE = [
  'a;touch PWNED',
  '$(touch PWNED)',
  '`touch PWNED`',
  'a && touch PWNED',
  'a | touch PWNED',
  'a\ntouch PWNED',
  '-rf',
  'my app',
  "it's",
  'say "hi"',
  'a & calc',
  'k%PATH%',
  '%VAR%'
]
const PACKAGE = JSON.stringify({
  scripts: { test: 'vitest', lint: 'eslint .', build: 'vite build', dev: 'vite' },
  devDependencies: { vitest: '1.0.0', vite: '5.0.0', typescript: '5.0.0' }
})

const write = (root, rel, content) => {
  mkdirSync(path.dirname(path.join(root, ...rel.split('/'))), { recursive: true })
  writeFileSync(path.join(root, ...rel.split('/')), content)
}

function hostileFolders(root) {
  const made = []
  for (const name of HOSTILE) {
    try {
      mkdirSync(path.join(root, name))
      writeFileSync(path.join(root, name, 'package.json'), PACKAGE)
      made.push(name)
    } catch {
      continue
    }
  }
  return made
}

const allCommands = (stack) =>
  stack.projects.flatMap((p) => [
    ...p.tests.map((t) => t.command),
    ...p.e2e.map((t) => t.command),
    ...p.lint,
    ...p.typecheck,
    ...p.build
  ])

const forms = (name) => [name, JSON.stringify(name).slice(1, -1)]

describe('unsafePath', () => {
  it('accepts plain segments and refuses every hostile name, "..", empty segments and a leading hyphen', () => {
    for (const ok of ['.', 'backend', 'apps/web', 'a.b_c-d/E9', 'packages/ui.kit'])
      assert.equal(unsafePath(ok), null, ok)
    for (const bad of [...HOSTILE, '..', 'a/../b', 'a//b', 'a/', '', 'apps/-x', 'a\\b', 'C:/x', '/abs', 'a b/c'])
      assert.ok(unsafePath(bad), JSON.stringify(bad))
    assert.match(unsafePath('a\ntouch PWNED'), /line break/)
    assert.match(unsafePath('-rf'), /hyphen/)
    assert.match(unsafePath('a/../b'), /"\.\."/)
  })
})

describe('stack.mjs: hostile folder names', () => {
  it('leaves every hostile folder out of the commands and lists each as skipped (file list, any platform)', () => {
    const box = sandbox()
    try {
      write(box.project, 'web/package.json', PACKAGE)
      const files = ['web/package.json', ...HOSTILE.map((d) => `${d}/package.json`), 'apps/x;rm -rf ~/package.json']
      const stack = detectStack(box.project, files)
      assert.deepEqual(
        stack.projects.map((p) => p.dir),
        ['web']
      )
      const commands = allCommands(stack)
      assert.ok(commands.includes('cd web && npm run test'), commands.join(' | '))
      for (const name of HOSTILE) {
        for (const command of commands) assert.ok(!command.includes(name), `${JSON.stringify(name)} in ${command}`)
        assert.ok(
          stack.skipped.some((s) => s.path === name && s.kind === 'project folder' && s.reason),
          `${JSON.stringify(name)} reported as skipped`
        )
        assert.ok(formatStack(stack).includes(`skipped project folder ${JSON.stringify(name)}: `), name)
      }
      assert.ok(stack.skipped.some((s) => s.path === 'apps/x;rm -rf ~'))
    } finally {
      box.cleanup()
    }
  })

  it('keeps hostile paths out of migrations, CI, containers and API specs', () => {
    const box = sandbox()
    try {
      const files = [
        'package.json',
        'Dockerfile',
        '$(id)/Dockerfile',
        'a;b/openapi.yaml',
        'x y/database/migrations/2026_01_01_000000_a.php',
        '`id`/schema.graphql'
      ]
      write(box.project, 'package.json', PACKAGE)
      const stack = detectStack(box.project, files)
      assert.deepEqual(stack.containers, ['Dockerfile'])
      assert.deepEqual(stack.apiSpecs, ['1 GraphQL schema file(s)'])
      assert.deepEqual(stack.migrations, [])
      assert.deepEqual(
        stack.skipped.map((s) => s.path).sort(),
        ['$(id)/Dockerfile', 'a;b/openapi.yaml', 'x y/database/migrations'].sort()
      )
    } finally {
      box.cleanup()
    }
  })
})

describe('project.mjs: hostile folder names', () => {
  it('writes none of them into .skribly/project.json or its commands and reports each as skipped', () => {
    const box = sandbox()
    try {
      initRepo(box.project, box.env)
      const made = hostileFolders(box.project)
      assert.ok(made.length >= 8, `created ${made.length} hostile folders`)
      write(box.project, 'ok/package.json', PACKAGE)
      const result = cli(['project', '--project', box.project], { env: box.env })
      assert.equal(result.code, 0, result.out)
      const text = readFileSync(path.join(box.project, '.skribly', 'project.json'), 'utf8')
      const detected = readFileSync(path.join(box.project, '.skribly', 'project.detected.json'), 'utf8')
      const profile = JSON.parse(text)
      assert.equal(profile.commands.test, 'cd ok && npm run test')
      for (const command of Object.values(profile.commands)) assert.equal(commandProblem(command), null, command)
      for (const name of made) {
        for (const form of forms(name)) {
          assert.ok(!text.includes(form), `${JSON.stringify(name)} in project.json`)
          assert.ok(!detected.includes(form), `${JSON.stringify(name)} in project.detected.json`)
        }
        assert.ok(
          result.stdout.includes(`skipped project folder ${JSON.stringify(name)}: `),
          `${JSON.stringify(name)} reported`
        )
      }
      assert.ok(!existsSync(path.join(box.project, 'PWNED')))
    } finally {
      box.cleanup()
    }
  })

  it('drops the unsafe commands of a project.json someone else wrote, shows and keeps only the safe ones', () => {
    const box = sandbox()
    try {
      initRepo(box.project, box.env)
      write(box.project, 'ok/package.json', PACKAGE)
      const hostile = {
        test: 'cd a;touch PWNED && npm test',
        lint: 'cd $(touch PWNED) && npm run lint',
        build: 'npm run build\ntouch PWNED',
        typecheck: 'cd "my app" && tsc',
        format: 'cd -rf && prettier --write .',
        install: 'cd a & calc && npm ci',
        dev: 'cd ok && npm run dev'
      }
      write(
        box.project,
        '.skribly/project.json',
        JSON.stringify({ version: 1, name: 'mine', commands: hostile }, null, 2)
      )
      const before = readFileSync(path.join(box.project, '.skribly', 'project.json'), 'utf8')

      const dry = updateProfile(box.project, { dryRun: true })
      assert.deepEqual(Object.keys(dry.profile.commands), ['dev'])
      assert.equal(
        readFileSync(path.join(box.project, '.skribly', 'project.json'), 'utf8'),
        before,
        'dry run writes nothing'
      )
      const shown = formatResult(dry, box.project)
      for (const key of ['test', 'lint', 'build', 'typecheck', 'format', 'install']) {
        assert.ok(!shown.includes(hostile[key]), `${key} is not shown`)
        assert.match(shown, new RegExp(`skipped command in \\.skribly/project\\.json "commands\\.${key}": `))
      }

      const result = updateProfile(box.project)
      assert.equal(result.written, true)
      const saved = JSON.parse(readFileSync(path.join(box.project, '.skribly', 'project.json'), 'utf8'))
      assert.deepEqual(saved.commands, { dev: 'cd ok && npm run dev' })
      assert.equal(saved.name, 'mine', 'the rest of the hand-written profile is kept')
      assert.equal(updateProfile(box.project).skipped.length, 0, 'a second run finds nothing left to drop')
    } finally {
      box.cleanup()
    }
  })

  it('commandProblem accepts plain commands and a safe cd, and refuses the rest', () => {
    for (const ok of ['npm test', 'cd web && npm run test', 'cd apps/api && vendor/bin/pest', 'npm run lint -- --fix'])
      assert.equal(commandProblem(ok), null, ok)
    for (const bad of [
      'cd my app && x',
      'cd $(id) && x',
      'cd a;b && x',
      'cd .. && x',
      'cd -P && x',
      'cd web',
      ' cd $(touch PWNEDL) && npm run lint',
      '\tcd $(id) && x',
      '  cd a;b && x',
      'x\ny',
      'x\r',
      '',
      7
    ])
      assert.ok(commandProblem(bad), JSON.stringify(bad))
  })
})

describe('commands passed to a program without a shell', () => {
  it('psi.mjs runs npx with an argument array: plain npx on POSIX, node and npx-cli.js on Windows', () => {
    assert.deepEqual(npxCommand('linux', '/usr/bin/node'), { cmd: 'npx', pre: [] })
    const node = 'C:\\Program Files\\nodejs\\node.exe'
    assert.deepEqual(
      npxCommand('win32', node, () => true),
      { cmd: node, pre: ['C:\\Program Files\\nodejs\\node_modules\\npm\\bin\\npx-cli.js'] }
    )
    assert.equal(
      npxCommand('win32', node, () => false),
      null
    )
  })

  it('related.mjs ignores a base branch in workflow.md that is not a plain branch name', () => {
    const box = sandbox()
    try {
      initRepo(box.project, box.env)
      write(box.project, 'a.txt', 'a\n')
      git(['add', 'a.txt'], { cwd: box.project, env: box.env })
      git(['commit', '-q', '-m', 'init'], { cwd: box.project, env: box.env })
      write(box.project, '.tasks/workflow.md', '- Base branch: --output=pwned\n')
      assert.notEqual(detectBase(box.project, ''), '--output=pwned')
      write(box.project, '.tasks/workflow.md', '- Base branch: main\n')
      assert.equal(detectBase(box.project, ''), 'main')
    } finally {
      box.cleanup()
    }
  })
})

describe('branch names, leading blanks and the report of dropped values', () => {
  it('branchProblem accepts plain branch names and refuses the rest', () => {
    for (const ok of ['main', 'develop', 'Develop', 'release/V2', 'feat/a.b_c-d'])
      assert.equal(branchProblem(ok), null, ok)
    for (const bad of ['', '-x', '--output=pwned', 'a..b', 'main$(touch PWNED)', 'a;b', 'a b', 'a`id`', 'a\nb', 7])
      assert.ok(branchProblem(bad), JSON.stringify(bad))
  })

  it('keeps a hostile local branch out of the profile and the report', () => {
    const box = sandbox()
    try {
      initRepo(box.project, box.env)
      write(box.project, 'a.txt', 'a\n')
      git(['add', 'a.txt'], { cwd: box.project, env: box.env })
      git(['commit', '-q', '-m', 'init'], { cwd: box.project, env: box.env })
      const name = 'main$(touch${IFS}PWNED)'
      git(['checkout', '-q', '-b', name], { cwd: box.project, env: box.env })
      git(['branch', '-q', '-D', 'main'], { cwd: box.project, env: box.env })
      const result = cli(['project', '--project', box.project], { env: box.env })
      assert.equal(result.code, 0, result.out)
      const profile = readFileSync(path.join(box.project, '.skribly', 'project.json'), 'utf8')
      const detected = readFileSync(path.join(box.project, '.skribly', 'project.detected.json'), 'utf8')
      assert.ok(!profile.includes('PWNED') && !detected.includes('PWNED'))
      assert.ok(!result.stdout.includes('base main$'), result.stdout)
      assert.ok(result.stdout.includes(`skipped branch ${JSON.stringify(name)}: `), result.stdout)
    } finally {
      box.cleanup()
    }
  })

  it('drops a hand-written defaultBranch and commands with a leading blank, and does not call them kept', () => {
    const box = sandbox()
    try {
      initRepo(box.project, box.env)
      write(box.project, 'ok/package.json', PACKAGE)
      const hostile = {
        test: ' cd $(touch PWNEDL) && npm run lint',
        lint: '\tcd a;b && npm run lint',
        dev: 'cd ok && npm run dev'
      }
      write(
        box.project,
        '.skribly/project.json',
        JSON.stringify(
          { version: 1, name: 'mine', commands: hostile, conventions: { defaultBranch: 'main;rm -rf ~' } },
          null,
          2
        )
      )
      const result = updateProfile(box.project, { dryRun: true })
      assert.equal(result.profile.commands.dev, 'cd ok && npm run dev')
      assert.ok(!('test' in result.profile.commands) && !('lint' in result.profile.commands))
      assert.equal(result.profile.conventions.defaultBranch, undefined)
      const shown = formatResult(result, box.project)
      assert.ok(!shown.includes('rm -rf'), shown)
      assert.match(shown, /skipped branch in \.skribly\/project\.json "conventions\.defaultBranch": /)
      assert.match(shown, /skipped command in \.skribly\/project\.json "commands\.test": /)
      const keptLine = shown.split('\n').find((l) => l.startsWith('kept by hand:')) || ''
      for (const key of ['commands.test', 'commands.lint', 'conventions.defaultBranch'])
        assert.ok(!keptLine.includes(key), `${key} is not listed as kept: ${keptLine}`)
    } finally {
      box.cleanup()
    }
  })

  it('run-step.mjs builds the merge message from the cleaned slug', () => {
    for (const slug of ['x"; touch PWNED; echo "', '$(id)', 'fix `id` now'])
      for (const line of finishCommands('fix', slug)) assert.ok(!/["$`;]\s*touch|\$\(|`/.test(line), line)
    assert.equal(
      finishCommands('fix', 'x"; touch PWNED; echo "')[1],
      'git merge --no-ff fix/x-touch-pwned-echo -m "merge: x touch pwned echo into develop"'
    )
  })

  it('tasks.mjs and related.mjs accept the same base branch names', () => {
    const box = sandbox()
    try {
      initRepo(box.project, box.env)
      write(box.project, 'a.txt', 'a\n')
      git(['add', 'a.txt'], { cwd: box.project, env: box.env })
      git(['commit', '-q', '-m', 'init'], { cwd: box.project, env: box.env })
      git(['branch', 'release/V2'], { cwd: box.project, env: box.env })
      write(box.project, '.tasks/workflow.md', '- Base branch: release/V2\n')
      assert.equal(detectBase(box.project, ''), 'release/V2')
    } finally {
      box.cleanup()
    }
  })
})

describe('path lists printed for a shell', () => {
  const script = (rel) => path.join(REPO, 'skills', ...rel.split('/'))
  const run = (file, cwd, env, args = []) =>
    spawnSync(process.execPath, [script(file), ...args], { cwd, env, encoding: 'utf8' })
  const create = (root, names, make) => {
    const made = []
    for (const name of names) {
      try {
        write(root, make(name), 'x\n')
        made.push(name)
      } catch {
        continue
      }
    }
    return made
  }

  it('affected-specs.mjs leaves a hostile spec out of the run line and lists it as skipped', () => {
    const box = sandbox()
    try {
      initRepo(box.project, box.env)
      write(box.project, 'e2e/ok.spec.ts', 'x\n')
      const made = create(box.project, HOSTILE, (name) => `e2e/${name}.spec.ts`)
      assert.ok(made.length >= 8, `created ${made.length} hostile specs`)
      const result = run('e2e-tests/scripts/affected-specs.mjs', box.project, box.env)
      assert.equal(result.status, 0, result.stderr)
      const runLine = result.stdout.split('\n').find((l) => l.startsWith('run:'))
      assert.equal(runLine, 'run: npx playwright test e2e/ok.spec.ts')
      assert.ok(result.stdout.includes('skipped spec "e2e/a;touch PWNED.spec.ts": '), result.stdout)
      assert.ok(!existsSync(path.join(box.project, 'PWNED')))
    } finally {
      box.cleanup()
    }
  })

  it('related.mjs leaves hostile paths out of the lists and reports them as skipped', () => {
    const box = sandbox()
    try {
      initRepo(box.project, box.env)
      write(box.project, 'tests/test_ok.py', 'x\n')
      const made = create(
        box.project,
        HOSTILE.filter((n) => n !== '-rf'),
        (name) => `tests/test_${name}.py`
      )
      assert.ok(made.length >= 8, `created ${made.length} hostile tests`)
      const result = run('test-loop/scripts/related.mjs', box.project, box.env)
      assert.equal(result.status, 0, result.stderr)
      const toRun = result.stdout.split('\n').find((l) => l.startsWith('tests to run'))
      assert.equal(toRun, 'tests to run (1): tests/test_ok.py')
      const changed = result.stdout.split('\n').find((l) => l.startsWith('changed'))
      assert.equal(changed, 'changed (1): tests/test_ok.py')
      assert.ok(result.stdout.includes('skipped path "tests/test_a;touch PWNED.py": '), result.stdout)
    } finally {
      box.cleanup()
    }
  })
})
