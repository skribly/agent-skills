/*
 * This file tests project profile detection, schema validation, and lesson handling.
 * It also verifies task completion events using isolated project repositories.
 */

import assert from 'node:assert/strict'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { describe, it } from 'node:test'
import { addLesson, parseLessons, rejectReason } from '../shared/scripts/lessons.mjs'
import {
  detectProfile,
  loadSchema,
  mergeProfile,
  readmeSummary,
  updateProfile,
  validate
} from '../shared/scripts/project.mjs'
import { completionEvent } from '../skills/task/scripts/tasks.mjs'
import { cli, git, initRepo, REPO, sandbox } from './helpers.mjs'

const CORE_SCHEMA = path.resolve(
  process.env.SKRIBLY_CORE_DIR || path.join(REPO, '..', 'skriblyCore'),
  'schema',
  'project.schema.json'
)
const write = (root, rel, content) => {
  mkdirSync(path.dirname(path.join(root, rel)), { recursive: true })
  writeFileSync(path.join(root, rel), typeof content === 'string' ? content : JSON.stringify(content, null, 2))
}
const readProfile = (root) => JSON.parse(readFileSync(path.join(root, '.skribly', 'project.json'), 'utf8'))

function nodeProject(box) {
  initRepo(box.project, box.env)
  write(box.project, 'package.json', {
    name: 'shop',
    description: 'A small shop',
    scripts: { dev: 'vite', build: 'vite build', test: 'vitest run', lint: 'eslint .' },
    devDependencies: { vitest: '1.0.0', vite: '5.0.0', react: '18.0.0', typescript: '5.0.0' }
  })
  write(box.project, 'package-lock.json', '{}')
  write(box.project, 'tsconfig.json', '{}')
  write(box.project, '.github/workflows/ci.yml', 'on: push\n')
  write(box.project, 'Dockerfile', 'FROM node:22\n')
  for (const msg of [
    'feat: add cart',
    'fix: keep totals',
    'docs: readme',
    'chore: bump deps',
    'feat(api): orders',
    'test: cart totals'
  ]) {
    git(['add', '-A'], { cwd: box.project, env: box.env })
    git(['commit', '-q', '--allow-empty', '-m', msg], { cwd: box.project, env: box.env })
  }
  return box.project
}

describe('project schema', () => {
  it(
    'the copy equals the @skribly/core schema when core is checked out next to this repository',
    { skip: !existsSync(CORE_SCHEMA) && 'skriblyCore not found' },
    () => {
      assert.equal(
        readFileSync(path.join(REPO, 'schema', 'project.schema.json'), 'utf8'),
        readFileSync(CORE_SCHEMA, 'utf8')
      )
    }
  )

  it('the validator rejects what the schema forbids', () => {
    const schema = loadSchema()
    assert.deepEqual(validate({ version: 1, name: 'x' }, schema), [])
    assert.ok(validate({ version: 2, name: '' }, schema).length >= 2)
    assert.ok(
      validate({ version: 1, name: 'x', packageManager: 'apt' }, schema).some((e) => e.includes('packageManager'))
    )
    assert.ok(validate({ version: 1, name: 'x', tracker: { url: 'nope', projectKey: 'docs' } }, schema).length === 2)
    assert.ok(
      validate({ version: 1, name: 'x', commands: { test: '' } }, schema).some((e) => e.includes('commands.test'))
    )
  })
})

describe('project detection', () => {
  it('detects a Node project with commands and commit conventions that match the schema', () => {
    const box = sandbox()
    try {
      const root = nodeProject(box)
      const profile = detectProfile(root)
      assert.deepEqual(validate(profile), [])
      assert.equal(profile.name, 'shop')
      assert.equal(profile.description, 'A small shop')
      assert.equal(profile.packageManager, 'npm')
      assert.deepEqual(profile.stack, ['node', 'docker'])
      assert.deepEqual(profile.languages, ['typescript'])
      assert.ok(profile.frameworks.includes('react') && profile.frameworks.includes('vite'))
      assert.deepEqual(profile.commands, {
        install: 'npm ci',
        dev: 'npm run dev',
        build: 'npm run build',
        test: 'npm run test',
        lint: 'npm run lint',
        typecheck: 'npx tsc --noEmit'
      })
      assert.equal(profile.conventions.commitStyle, 'conventional')
      assert.equal(profile.conventions.commitLanguage, 'en')
      assert.equal(profile.conventions.defaultBranch, 'main')
      assert.ok(profile.conventions.notes.some((n) => n.includes('.github/workflows/ci.yml')))
    } finally {
      box.cleanup()
    }
  })

  for (const [label, files, expect] of [
    [
      'Python with poetry',
      {
        'pyproject.toml':
          '[tool.poetry]\nname = "api"\ndescription = "An API"\n\n[tool.poetry.dependencies]\nfastapi = "*"\npytest = "*"\nruff = "*"\n',
        'poetry.lock': ''
      },
      { name: 'api', packageManager: 'poetry', test: 'poetry run pytest', install: 'poetry install' }
    ],
    [
      'Laravel',
      {
        'composer.json': JSON.stringify({
          name: 'acme/site',
          require: { 'laravel/framework': '^11' },
          'require-dev': { 'pestphp/pest': '*', 'laravel/pint': '*' }
        })
      },
      { name: 'acme/site', packageManager: 'composer', test: 'php artisan test', dev: 'php artisan serve' }
    ],
    [
      'Go',
      { 'go.mod': 'module github.com/acme/tool\n\ngo 1.23\n', 'main.go': 'package main\n' },
      { name: 'tool', packageManager: 'go', test: 'go test ./...', dev: 'go run .' }
    ],
    [
      'Rust',
      { 'Cargo.toml': '[package]\nname = "crab"\nversion = "0.1.0"\n' },
      { name: 'crab', packageManager: 'cargo', test: 'cargo test', build: 'cargo build' }
    ]
  ]) {
    it(`detects ${label}`, () => {
      const box = sandbox()
      try {
        for (const [rel, content] of Object.entries(files)) write(box.project, rel, content)
        const profile = detectProfile(box.project)
        assert.deepEqual(validate(profile), [])
        assert.equal(profile.name, expect.name)
        assert.equal(profile.packageManager, expect.packageManager)
        for (const key of ['test', 'install', 'dev', 'build'])
          if (expect[key]) assert.equal(profile.commands[key], expect[key], key)
      } finally {
        box.cleanup()
      }
    })
  }

  it('takes the description from the README when no manifest has one', () => {
    assert.equal(
      readmeSummary(
        '<p align="center"><img src="x.svg"></p>\n\n# Shop\n\n![badge](b.svg)\n\nA **tiny** shop for [books](https://x.test).\n'
      ),
      'A tiny shop for books.'
    )
  })
})

describe('project profile updates', () => {
  it('writes the profile, then keeps values set or deleted by hand and refreshes the rest', () => {
    const box = sandbox()
    try {
      const root = nodeProject(box)
      const first = updateProfile(root, { now: new Date('2026-11-08T10:00:00Z') })
      assert.ok(first.created && first.written)
      const written = readProfile(root)
      assert.equal(written.$schema, 'https://core.skribly.pl/schemas/project.schema.json')
      assert.equal(written.updatedAt, '2026-11-08T10:00:00.000Z')
      assert.deepEqual(validate(written), [])

      written.commands.test = 'npm test -- --run'
      delete written.commands.dev
      written.conventions.codeLanguage = 'en'
      written.tracker = { url: 'https://tracker.example.test', projectKey: 'SHOP' }
      writeFileSync(path.join(root, '.skribly', 'project.json'), JSON.stringify(written, null, 2))
      write(root, 'package.json', {
        name: 'shop',
        scripts: { dev: 'vite', build: 'vite build', test: 'vitest run', lint: 'biome lint' },
        devDependencies: { vitest: '1.0.0', vite: '5.0.0', typescript: '5.0.0' }
      })
      write(root, 'pnpm-lock.yaml', '')

      const second = updateProfile(root)
      const after = readProfile(root)
      assert.equal(after.commands.test, 'npm test -- --run', 'hand-set command kept')
      assert.equal(after.commands.dev, undefined, 'deleted value stays deleted')
      assert.equal(after.conventions.codeLanguage, 'en')
      assert.equal(after.tracker.projectKey, 'SHOP')
      assert.equal(after.packageManager, 'pnpm', 'detected value refreshed')
      assert.equal(after.commands.lint, 'pnpm lint')
      assert.equal(after.description, undefined, 'detected value that disappeared is removed')
      assert.deepEqual(second.kept, ['commands.test'])
      assert.deepEqual(validate(after), [])

      const third = updateProfile(root)
      assert.equal(third.written, false, 'nothing changes on a second identical run')
    } finally {
      box.cleanup()
    }
  })

  it('refuses to touch a profile that is not valid JSON or would not match the schema', () => {
    const box = sandbox()
    try {
      write(box.project, '.skribly/project.json', '{ broken')
      assert.throws(() => updateProfile(box.project), /not valid JSON/)
      assert.equal(readFileSync(path.join(box.project, '.skribly', 'project.json'), 'utf8'), '{ broken')
      write(box.project, '.skribly/project.json', { version: 1, name: 'x', packageManager: 'apt' })
      assert.throws(() => updateProfile(box.project), /would not match the schema/)
    } finally {
      box.cleanup()
    }
  })

  it('merges a profile without a previous detection by keeping every existing value', () => {
    const { profile } = mergeProfile({ version: 1, name: 'mine', commands: { test: 'make test' } }, null, {
      version: 1,
      name: 'detected',
      commands: { test: 'npm test', lint: 'npm run lint' }
    })
    assert.equal(profile.name, 'mine')
    assert.deepEqual(profile.commands, { test: 'make test', lint: 'npm run lint' })
  })

  it('keeps a $schema reference set by hand', () => {
    const local = './node_modules/@skribly/core/schema/project.schema.json'
    assert.equal(
      mergeProfile({ $schema: local, version: 1, name: 'mine' }, null, { version: 1, name: 'detected' }).profile
        .$schema,
      local
    )
    assert.equal(
      mergeProfile(null, null, { version: 1, name: 'detected' }).profile.$schema,
      'https://core.skribly.pl/schemas/project.schema.json'
    )
  })

  it('the CLI writes the profile on `project` and on a project-scope install, unless --no-detect', () => {
    const box = sandbox()
    try {
      const root = nodeProject(box)
      const dry = cli(['project', '--project', root, '--dry-run'], { env: box.env })
      assert.equal(dry.code, 0, dry.out)
      assert.match(dry.out, /would be created/)
      assert.ok(!existsSync(path.join(root, '.skribly')))
      const skipped = cli(['install', '--target', 'claude', '--project', root, '--skills', 'project', '--no-detect'], {
        env: box.env
      })
      assert.equal(skipped.code, 0, skipped.out)
      assert.ok(!existsSync(path.join(root, '.skribly')))
      const installed = cli(['install', '--target', 'claude', '--project', root, '--skills', 'project'], {
        env: box.env
      })
      assert.equal(installed.code, 0, installed.out)
      assert.match(installed.out, /project\.json: created/)
      assert.equal(readProfile(root).name, 'shop')
    } finally {
      box.cleanup()
    }
  })
})

describe('lessons', () => {
  it('appends dated lessons, skips duplicates and lists them', () => {
    const box = sandbox()
    try {
      assert.equal(
        addLesson(box.project, {
          source: 'test-loop',
          kind: 'command',
          text: '`npm test -- src/cart` runs one file',
          date: '2026-11-08'
        }).added,
        true
      )
      assert.equal(
        addLesson(box.project, { source: 'review', kind: 'command', text: 'npm test -- src/cart runs one file' }).added,
        false
      )
      addLesson(box.project, {
        source: 'debug',
        kind: 'pitfall',
        text: 'e2e needs npm run db:seed first, DB_PASSWORD lives in .env',
        date: '2026-11-08'
      })
      const text = readFileSync(path.join(box.project, '.skribly', 'lessons.md'), 'utf8')
      assert.match(text, /^# Project lessons/)
      assert.deepEqual(
        parseLessons(text).map((l) => `${l.date} ${l.source} ${l.kind}`),
        ['2026-11-08 test-loop command', '2026-11-08 debug pitfall']
      )
    } finally {
      box.cleanup()
    }
  })

  it('refuses secrets, multi-line text and unknown kinds', () => {
    const box = sandbox()
    try {
      const token = ['gh', 'p_', 'A1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6Q7r8'].join('')
      const key = ['AK', 'IA', 'ABCDEFGHIJKLMNOP'].join('')
      const random = ['x9Kp2', 'LmQ7vR3tW8yZ1aB4', 'cD6eF0gH5jN'].join('')
      for (const text of [
        `use ${token}`,
        `aws ${key}`,
        'password=hunter22',
        'postgres://app:pw@db:5432/app',
        `key ${random}`
      ])
        assert.match(rejectReason(text), /secret/, text)
      assert.equal(rejectReason('tests live in packages/frontend-components/src/features/cart'), null)
      assert.match(rejectReason('two\nlines'), /one line/)
      assert.throws(() => addLesson(box.project, { source: 'task', kind: 'idea', text: 'x' }), /--kind/)
      assert.ok(!existsSync(path.join(box.project, '.skribly', 'lessons.md')))
    } finally {
      box.cleanup()
    }
  })
})

describe('skills.task.completed', () => {
  it('builds the core event from the task state', () => {
    const event = completionEvent({
      state: { task: 'SHOP-42', title: 'Keep cart totals', status: 'done' },
      meta: { key: 'SHOP-42' },
      profile: { tracker: { projectKey: 'SHOP' } },
      now: new Date('2026-11-08T10:00:00Z'),
      id: 'e1'
    })
    assert.deepEqual(event, {
      specversion: '1.0',
      id: 'e1',
      source: 'agent-skills',
      type: 'skills.task.completed',
      time: '2026-11-08T10:00:00.000Z',
      subject: 'SHOP-42',
      datacontenttype: 'application/json',
      data: {
        taskId: 'SHOP-42',
        skill: 'task',
        issueKey: 'SHOP-42',
        outcome: 'success',
        projectId: 'SHOP',
        summary: 'Keep cart totals'
      }
    })
    assert.equal(completionEvent({ state: { task: 'fix-sort', status: 'blocked' } }).data.outcome, 'failure')
    assert.equal(
      completionEvent({ state: { task: 'fix-sort', status: 'done' }, outcome: 'skipped' }).data.issueKey,
      null
    )
  })
})
