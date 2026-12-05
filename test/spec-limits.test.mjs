/*
 * Tests of the Agent Skills specification limits: `manifest --check` of a temporary copy of the CLI refuses a planted
 * skill that breaks one limit (65-character name, no license, long compatibility, foreign metadata.version), and
 * .tools/validate-skills.mjs reports a missing reference validator, fails with --require and runs a stand-in one.
 */

import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { chmodSync, cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { describe, it } from 'node:test'
import { REPO, sandbox } from './helpers.mjs'

const VALIDATE = path.join(REPO, '.tools', 'validate-skills.mjs')
const pkg = JSON.parse(readFileSync(path.join(REPO, 'package.json'), 'utf8'))

function copyRepo(dir) {
  for (const part of ['cli', 'shared', 'templates', 'schema', 'package.json', 'skills/task', 'skills/commit'])
    cpSync(path.join(REPO, part), path.join(dir, part), { recursive: true })
  return dir
}

const run = (repo, ...args) =>
  spawnSync(process.execPath, [path.join(repo, 'cli', 'agent-skills.mjs'), ...args], { encoding: 'utf8' })

function skill(name, fields = {}) {
  const f = {
    license: pkg.license,
    compatibility: 'Requires Node.js 20+.',
    version: pkg.version,
    ...fields
  }
  const lines = [
    '---',
    `name: ${name}`,
    'description: Plants a skill to test the specification limits of the manifest check. Use for the spec-limits tests only.',
    f.license === undefined ? null : `license: ${f.license}`,
    f.compatibility === undefined ? null : `compatibility: ${f.compatibility}`,
    'metadata:',
    '  title: Planted skill',
    '  category: meta',
    '  tags: test',
    f.version === undefined ? null : `  version: ${f.version}`,
    '---',
    '',
    '# Planted',
    ''
  ]
  return lines.filter((l) => l !== null).join('\n')
}

const evalsFor = (name) =>
  JSON.stringify({
    skill_name: name,
    evals: [],
    trigger_queries: {
      should_trigger: ['one', 'two', 'three', 'four'].map((n) => `prompt ${n} for ${name}`),
      should_not_trigger: ['one', 'two', 'three', 'four'].map((n) => `unrelated prompt ${n}`)
    }
  })

function plant(repo, name, fields) {
  const dir = path.join(repo, 'skills', name)
  mkdirSync(dir, { recursive: true })
  writeFileSync(path.join(dir, 'SKILL.md'), skill(name, fields))
  mkdirSync(path.join(dir, 'evals'))
  writeFileSync(path.join(dir, 'evals', 'evals.json'), evalsFor(name))
  return dir
}

describe('manifest --check enforces the Agent Skills limits', () => {
  const cases = [
    ['a 65-character name', 'a'.repeat(65), {}, /max 64 chars/],
    ['no license', 'no-license', { license: undefined }, /license missing/],
    ['a license that differs from package.json', 'other-license', { license: 'Apache-2.0' }, /differs from package/],
    ['no compatibility', 'no-compat', { compatibility: undefined }, /compatibility missing/],
    ['a compatibility over 500 characters', 'long-compat', { compatibility: 'x'.repeat(501) }, /max 500/],
    ['no metadata.version', 'no-version', { version: undefined }, /metadata\.version missing/],
    ['a metadata.version that differs from package.json', 'old-version', { version: '0.0.1' }, /differs from/]
  ]

  it('passes on a clean copy with a planted valid skill', () => {
    const box = sandbox()
    try {
      const repo = copyRepo(path.join(box.dir, 'repo'))
      plant(repo, 'valid-skill')
      assert.equal(run(repo, 'manifest', '--write').status, 0)
      const r = run(repo, 'manifest', '--check')
      assert.equal(r.status, 0, r.stdout + r.stderr)
    } finally {
      box.cleanup()
    }
  })

  for (const [label, name, fields, pattern] of cases) {
    it(`exits 1 on ${label}`, () => {
      const box = sandbox()
      try {
        const repo = copyRepo(path.join(box.dir, 'repo'))
        assert.equal(run(repo, 'manifest', '--write').status, 0)
        plant(repo, name, fields)
        const r = run(repo, 'manifest', '--check')
        assert.equal(r.status, 1)
        assert.match(r.stdout, pattern)
      } finally {
        box.cleanup()
      }
    })
  }
})

describe('.tools/validate-skills.mjs', () => {
  const validate = (env, ...args) => spawnSync(process.execPath, [VALIDATE, ...args], { env, encoding: 'utf8' })

  it('says the validator is missing, exits 0, and exits 1 with --require', () => {
    const box = sandbox()
    try {
      const empty = path.join(box.dir, 'empty-bin')
      mkdirSync(empty)
      const env = { ...box.env, PATH: empty }
      delete env.SKILLS_REF
      const r = validate(env)
      assert.equal(r.status, 0, r.stderr)
      assert.match(r.stdout, /not installed/)
      assert.equal(validate(env, '--require').status, 1)
      assert.equal(validate({ ...env, SKILLS_REF: 'skills-ref' }, '--require').status, 1, 'a relative SKILLS_REF')
    } finally {
      box.cleanup()
    }
  })

  it('runs the validator on every skill and fails when one fails', { skip: process.platform === 'win32' }, () => {
    const box = sandbox()
    try {
      const bin = path.join(box.dir, 'bin')
      mkdirSync(bin)
      const fake = path.join(bin, 'skills-ref')
      writeFileSync(
        fake,
        '#!/bin/sh\ncase "$2" in *bad*) echo "Validation failed for $2" >&2; exit 1;; esac\necho ok\n'
      )
      chmodSync(fake, 0o755)
      const skills = path.join(box.dir, 'skills')
      for (const name of ['good-one', 'good-two']) {
        mkdirSync(path.join(skills, name), { recursive: true })
        writeFileSync(path.join(skills, name, 'SKILL.md'), skill(name))
      }
      const env = { ...box.env, PATH: bin }
      delete env.SKILLS_REF
      const ok = validate(env, '--skills', skills, '--require')
      assert.equal(ok.status, 0, ok.stdout + ok.stderr)
      assert.match(ok.stdout, /2 skills pass/)
      mkdirSync(path.join(skills, 'bad-one'))
      writeFileSync(path.join(skills, 'bad-one', 'SKILL.md'), skill('bad-one'))
      const bad = validate({ ...env, PATH: path.join(box.dir, 'none'), SKILLS_REF: fake }, '--skills', skills)
      assert.equal(bad.status, 1)
      assert.match(bad.stdout, /FAIL bad-one/)
      rmSync(path.join(skills, 'bad-one'), { recursive: true })
    } finally {
      box.cleanup()
    }
  })
})
