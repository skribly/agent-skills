/*
 * This file tests the skills manifest and skill front matter contracts.
 * It verifies required entries, repository checks, limits, and parser errors.
 */

import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, it } from 'node:test'
import { FrontmatterError, parseFrontmatter } from '../cli/lib/frontmatter.mjs'
import {
  CATEGORIES,
  checkRepo,
  LIMITS,
  loadSkills,
  readPackage,
  TARGET_IDS,
  validateSkill
} from '../cli/lib/skills.mjs'
import { cli, REPO } from './helpers.mjs'

const REQUIRED = [
  'task',
  'commit',
  'handoff',
  'test-loop',
  'orchestrate',
  'review',
  'project-docs',
  'security-audit',
  'wcag-audit',
  'seo-audit',
  'browser-check',
  'estimate',
  'token-saver'
]

describe('skills.json manifest', () => {
  const manifest = JSON.parse(readFileSync(path.join(REPO, 'skills.json'), 'utf8'))

  it('has the stable contract shape', () => {
    assert.equal(manifest.version, 1)
    assert.ok(Array.isArray(manifest.skills) && manifest.skills.length >= REQUIRED.length)
    for (const s of manifest.skills) {
      assert.deepEqual(Object.keys(s), [
        'name',
        'title',
        'description',
        'category',
        'path',
        'targets',
        'invocation',
        'tags',
        'stacks',
        'tokens',
        'budget'
      ])
      assert.equal(s.path, `skills/${s.name}`)
      assert.ok(CATEGORIES.includes(s.category), `${s.name} category`)
      assert.ok(s.targets.length && s.targets.every((t) => TARGET_IDS.includes(t)), `${s.name} targets`)
      assert.ok(s.tags.length, `${s.name} tags`)
      assert.ok(Array.isArray(s.stacks), `${s.name} stacks`)
      assert.ok(Number.isInteger(s.tokens) && s.tokens <= s.budget, `${s.name} within its token budget`)
      assert.equal(typeof s.title, 'string')
    }
  })

  it('contains every required skill, sorted by name', () => {
    const names = manifest.skills.map((s) => s.name)
    for (const name of REQUIRED) assert.ok(names.includes(name), `missing ${name}`)
    assert.deepEqual(names, [...names].sort())
  })

  it('is in sync with SKILL.md files and template copies (manifest --check)', () => {
    const { errors } = checkRepo(REPO)
    assert.deepEqual(errors, [])
    const result = cli(['manifest', '--check'])
    assert.equal(result.code, 0, result.out)
    assert.match(result.stdout, /^ok: \d+ skills valid/)
    const pl = cli(['manifest', '--check', '--lang', 'pl'])
    assert.match(pl.stdout, /^ok: poprawne skille: \d+; /)
  })
})

describe('SKILL.md files', () => {
  const skills = loadSkills(REPO)

  for (const skill of skills) {
    it(`${skill.name}: front matter, budget and links`, () => {
      assert.equal(skill.name, skill.dirName)
      assert.ok(skill.description.length <= LIMITS.description)
      assert.ok(skill.lines <= LIMITS.skillLines, `${skill.lines} lines`)
      assert.match(skill.description, /Use (for|when)/, 'description should say when to use the skill')
      assert.deepEqual(validateSkill(skill, readPackage(REPO)), [])
    })
  }

  it('carry the spec fields, with license and metadata.version equal to package.json', () => {
    const pkg = JSON.parse(readFileSync(path.join(REPO, 'package.json'), 'utf8'))
    for (const skill of skills) {
      assert.equal(skill.frontmatter.license, pkg.license, skill.name)
      assert.equal(skill.version, pkg.version, skill.name)
      assert.equal(typeof skill.frontmatter.compatibility, 'string', skill.name)
      assert.ok(skill.frontmatter.compatibility.length <= LIMITS.compatibility, skill.name)
    }
  })

  it('contain no personal absolute paths', () => {
    for (const skill of skills) {
      assert.doesNotMatch(skill.text, /\/Users\/|C:\\Users\\|\/home\/[a-z]/i, skill.name)
    }
  })
})

describe('front matter parser', () => {
  it('parses scalars and one nested map', () => {
    const { data, body } = parseFrontmatter(
      "---\nname: x\ndescription: \"a: b\"\nmetadata:\n  title: 'It''s'\n  tags: a, b\n---\nBody\n"
    )
    assert.deepEqual(data, { name: 'x', description: 'a: b', metadata: { title: "It's", tags: 'a, b' } })
    assert.equal(body, 'Body\n')
  })

  it('rejects plain values a real YAML parser would misread', () => {
    assert.throws(() => parseFrontmatter('---\ndescription: Use for: things\n---\n'), FrontmatterError)
    assert.throws(() => parseFrontmatter('---\ndescription: see #12 here\n---\n'), FrontmatterError)
    assert.throws(() => parseFrontmatter('---\ndescription: [x]\n---\n'), FrontmatterError)
    assert.throws(() => parseFrontmatter('no front matter'), FrontmatterError)
  })
})
