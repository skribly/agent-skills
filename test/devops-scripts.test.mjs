/*
 * This file tests development operations scripts across migration, container, CI, dependency, and release checks.
 * It verifies their parsers, classifiers, formatters, and command line behavior.
 */

import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { writeFileSync } from 'node:fs'
import path from 'node:path'
import { describe, it } from 'node:test'
import { lintGithub, lintGitlab } from '../skills/ci-setup/scripts/ci-lint.mjs'
import { kindOf, lint as lintMigration, MIGRATION } from '../skills/db-migrations/scripts/migration-lint.mjs'
import {
  bump,
  format as formatOutdated,
  fromComposer,
  fromNpm,
  fromPip,
  fromPoetry,
  group
} from '../skills/deps-update/scripts/outdated.mjs'
import { instructions, lintCompose, lintDockerfile } from '../skills/docker/scripts/docker-lint.mjs'
import { classify, group as groupChanges, markdown } from '../skills/release-notes/scripts/changes.mjs'
import { git, initRepo, REPO, sandbox } from './helpers.mjs'

const rules = (findings) => findings.map((f) => f.rule)

describe('db-migrations: migration-lint', () => {
  it('recognises migration files and their framework', () => {
    assert.ok(MIGRATION.test('shop/migrations/0042_add_total.py'))
    assert.ok(MIGRATION.test('database/migrations/2026_10_01_000000_add_total.php'))
    assert.ok(MIGRATION.test('prisma/migrations/20261001_init/migration.sql'))
    assert.ok(!MIGRATION.test('src/models.py'))
    assert.equal(kindOf('alembic/versions/abc.py', 'from alembic import op'), 'alembic')
  })

  it('flags risky SQL', () => {
    const sql =
      'ALTER TABLE orders ADD COLUMN total integer NOT NULL;\nCREATE INDEX idx_orders_user ON orders (user_id);\nALTER TABLE orders RENAME COLUMN qty TO quantity;\nALTER TABLE orders ADD CONSTRAINT fk FOREIGN KEY (user_id) REFERENCES users(id);\nCREATE INDEX CONCURRENTLY ok_idx ON orders (status);\nALTER TABLE t ADD COLUMN flag boolean NOT NULL DEFAULT false;\n'
    const f = lintMigration('prisma/migrations/1/migration.sql', sql)
    assert.deepEqual(rules(f).sort(), ['fk-validate', 'index-locks', 'not-null-no-default', 'rename'])
    assert.equal(f.find((x) => x.rule === 'index-locks').line, 2)
  })

  it('flags Django and Laravel patterns', () => {
    const django =
      "operations = [\n  migrations.AddField(model_name='order', name='total', field=models.IntegerField()),\n  migrations.AddField(model_name='order', name='note', field=models.TextField(null=True)),\n  migrations.RemoveField(model_name='order', name='old'),\n  migrations.RunPython(backfill),\n]"
    assert.deepEqual(rules(lintMigration('shop/migrations/0042_x.py', django)).sort(), [
      'backfill',
      'drop',
      'irreversible',
      'not-null-no-default'
    ])
    const laravel =
      "<?php\nreturn new class extends Migration {\n  public function up(): void {\n    Schema::table('orders', function (Blueprint $t) { $t->index('user_id'); $t->renameColumn('qty', 'quantity'); });\n  }\n  public function down(): void {\n  }\n};"
    assert.deepEqual(rules(lintMigration('database/migrations/2026_x.php', laravel)).sort(), [
      'index-locks',
      'irreversible',
      'rename'
    ])
  })
})

describe('docker: docker-lint', () => {
  it('parses continuation lines', () => {
    assert.deepEqual(instructions('FROM node:22\nRUN a \\\n  && b\n# c\nCMD ["node"]'), [
      { line: 1, instr: 'FROM', args: 'node:22' },
      { line: 2, instr: 'RUN', args: 'a && b' },
      { line: 5, instr: 'CMD', args: '["node"]' }
    ])
  })

  it('finds the classic Dockerfile problems', () => {
    const df =
      'FROM node\nWORKDIR /app\nCOPY . .\nRUN npm install\nRUN apt-get update && apt-get install -y curl\nENV API_KEY=abc123\nRUN npm run build\nCMD npm start\n'
    const r = rules(lintDockerfile('Dockerfile', df))
    for (const rule of [
      'unpinned-image',
      'root-user',
      'cache-busting',
      'npm-ci',
      'apt-slim',
      'apt-cache',
      'secret-in-image',
      'single-stage',
      'shell-form',
      'no-healthcheck'
    ])
      assert.ok(r.includes(rule), rule)
  })

  it('accepts a good multi-stage Dockerfile', () => {
    const df =
      'FROM node:22.11-alpine AS build\nWORKDIR /app\nCOPY package.json package-lock.json ./\nRUN npm ci\nCOPY . .\nRUN npm run build\n\nFROM node:22.11-alpine\nWORKDIR /app\nCOPY --from=build /app/dist ./dist\nUSER node\nHEALTHCHECK CMD wget -qO- http://localhost:3000/health || exit 1\nCMD ["node", "dist/server.js"]\n'
    assert.deepEqual(lintDockerfile('Dockerfile', df), [])
  })

  it('reviews compose files', () => {
    const compose =
      'version: "3.8"\nservices:\n  app:\n    build: .\n    depends_on: [db]\n    volumes:\n      - /var/run/docker.sock:/var/run/docker.sock\n  db:\n    image: postgres\n    ports:\n      - "5432:5432"\n    environment:\n      POSTGRES_PASSWORD: secret123\n'
    const r = rules(lintCompose('docker-compose.yml', compose))
    for (const rule of [
      'obsolete-version',
      'unpinned-image',
      'exposed-db',
      'plain-secret',
      'docker-socket',
      'startup-order'
    ])
      assert.ok(r.includes(rule), rule)
    const safe =
      'services:\n  db:\n    image: postgres:17\n    restart: unless-stopped\n    ports:\n      - "127.0.0.1:5432:5432"\n    environment:\n      POSTGRES_PASSWORD: ${DB_PASSWORD}\n'
    assert.deepEqual(lintCompose('compose.yml', safe), [])
  })
})

describe('ci-setup: ci-lint', () => {
  it('flags injection, pr_target checkout, unpinned actions and missing hardening', () => {
    const wf = [
      'on:',
      '  pull_request_target:',
      'jobs:',
      '  build:',
      '    runs-on: ubuntu-latest',
      '    steps:',
      '      - uses: actions/checkout@v4',
      '        with:',
      '          ref: ${{ github.event.pull_request.head.sha }}',
      '      - uses: some/action@main',
      '      - uses: actions/setup-node@v4',
      '      - run: echo "${{ github.event.pull_request.title }}"'
    ].join('\n')
    const r = rules(lintGithub('.github/workflows/ci.yml', wf))
    for (const rule of ['permissions', 'pr-target-checkout', 'unpinned-action', 'cache', 'script-injection', 'timeout'])
      assert.ok(r.includes(rule), rule)
  })

  it('passes a hardened workflow', () => {
    const wf =
      'on:\n  pull_request:\npermissions:\n  contents: read\nconcurrency:\n  group: ci-${{ github.ref }}\n  cancel-in-progress: true\njobs:\n  test:\n    runs-on: ubuntu-latest\n    timeout-minutes: 10\n    steps:\n      - uses: actions/checkout@v4\n      - uses: actions/setup-node@v4\n        with:\n          cache: npm\n      - run: npm ci && npm test\n'
    assert.deepEqual(lintGithub('ci.yml', wf), [])
  })

  it('reviews GitLab CI', () => {
    const r = rules(
      lintGitlab('.gitlab-ci.yml', 'image: node\ntest:\n  script:\n    - npm ci\n    - echo $CI_MERGE_REQUEST_TITLE\n')
    )
    for (const rule of ['workflow-rules', 'unpinned-image', 'cache', 'timeout', 'script-injection'])
      assert.ok(r.includes(rule), rule)
  })
})

describe('deps-update: outdated', () => {
  it('classifies semver bumps (0.x minor counts as major)', () => {
    assert.equal(bump('1.2.3', '1.2.9'), 'patch')
    assert.equal(bump('1.2.3', '1.4.0'), 'minor')
    assert.equal(bump('1.2.3', '2.0.0'), 'major')
    assert.equal(bump('0.3.1', '0.4.0'), 'major')
    assert.equal(bump('v7.8.0', '7.9.1'), 'minor')
  })

  it('normalises npm, composer, pip and poetry output', () => {
    const npm = fromNpm({
      react: { current: '18.3.1', wanted: '18.3.1', latest: '19.1.0', type: 'dependencies' },
      vitest: { current: '2.1.0', wanted: '2.1.9', latest: '2.1.9', type: 'devDependencies' },
      left: { wanted: '1.0.0', latest: '1.0.0' }
    })
    const g = group(npm)
    assert.deepEqual([g.major.length, g.patch.length, g.missing.length], [1, 1, 1])
    assert.equal(g.patch[0].type, 'dev')
    const composer = fromComposer({
      installed: [
        { name: 'laravel/framework', version: 'v11.2.0', latest: 'v12.1.0', 'latest-status': 'update-possible' },
        { name: 'x/y', version: '1.0.0', latest: '1.0.0', 'latest-status': 'up-to-date' }
      ]
    })
    assert.deepEqual(
      composer.map((p) => `${p.name} ${p.current} ${p.latest}`),
      ['laravel/framework 11.2.0 12.1.0']
    )
    assert.equal(fromPip([{ name: 'django', version: '5.0.1', latest_version: '5.1.2' }])[0].latest, '5.1.2')
    assert.deepEqual(
      fromPoetry('django 5.0.1 5.1.2 A web framework\nrequests (!) 2.31.0 2.32.3 HTTP').map((p) => p.name),
      ['django', 'requests']
    )
    const text = formatOutdated([{ manager: 'npm', packages: npm }])
    assert.match(text, /npm: 2 outdated \(major 1, minor 0, patch 1\)/)
    assert.match(text, /react 18\.3\.1 -> 19\.1\.0 {2}https:\/\/www\.npmjs\.com\/package\/react/)
  })
})

describe('release-notes: changes', () => {
  it('classifies conventional and free-form commits', () => {
    assert.deepEqual(classify('feat(cart)!: drop legacy coupons (#41)', 'BREAKING CHANGE: coupons API removed\n'), {
      type: 'feat',
      scope: 'cart',
      text: 'Drop legacy coupons',
      refs: ['#41'],
      breaking: true,
      note: 'coupons API removed'
    })
    assert.equal(classify('Fixed login redirect for ABC-12').type, 'fix')
    assert.deepEqual(classify('Fixed login redirect for ABC-12').refs, ['ABC-12'])
    assert.equal(classify('chore(deps): bump vite to 6').type, 'deps')
  })

  it('builds grouped Markdown without trailers, against a real repository', () => {
    const box = sandbox()
    try {
      initRepo(box.project, box.env)
      const commit = (msg) => {
        writeFileSync(path.join(box.project, 'f.txt'), msg)
        git(['add', '.'], { cwd: box.project, env: box.env })
        git(['commit', '-q', '-m', msg], { cwd: box.project, env: box.env })
      }
      commit('chore: init')
      git(['tag', 'v1.0.0'], { cwd: box.project, env: box.env })
      commit('feat: export orders to CSV (#12)\n\nCo-Authored-By: Bot <bot@example.test>')
      commit('fix(auth): keep session after password reset')
      commit('ci: cache npm')
      const r = spawnSync(process.execPath, [path.join(REPO, 'skills', 'release-notes', 'scripts', 'changes.mjs')], {
        cwd: box.project,
        env: box.env,
        encoding: 'utf8'
      })
      assert.equal(r.status, 0, r.stderr)
      assert.match(r.stdout, /3 commits since v1\.0\.0; 2 listed/)
      assert.match(r.stdout, /### Features\n\n- Export orders to CSV \(#12\)/)
      assert.match(r.stdout, /### Fixes\n\n- \*\*auth:\*\* Keep session after password reset/)
      assert.doesNotMatch(r.stdout, /Co-Authored-By|cache npm/)
      assert.match(
        markdown(groupChanges([{ hash: 'a', subject: 'docs: update readme', body: '' }]), { title: '1.1.0' }),
        /^## 1\.1\.0\n\n### Documentation/
      )
    } finally {
      box.cleanup()
    }
  })
})
