/*
 * Multi-line values in SKILL.md front matter, as third-party skills write them: a plain value that starts on the
 * line after `key:` (vercel-labs/agent-skills, vercel-composition-patterns, read 2026-11-22), a plain or quoted value
 * continued on indented lines, and the block scalars `>`, `>-`, `>+`, `|`, `|-`, `|+` with an indentation digit,
 * each against the result the YAML 1.2 rules give. A skill folder laid out like that repository, built at run time,
 * installs with `--scope project` into a sandbox project, without the network.
 */

import assert from 'node:assert/strict'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { describe, it } from 'node:test'
import { FrontmatterError, parseFrontmatter } from '../cli/lib/frontmatter.mjs'
import { cli, sandbox } from './helpers.mjs'

const read = (yaml) => parseFrontmatter(`---\n${yaml}\n---\nBody\n`).data

const VERCEL_STYLE = [
  '---',
  'name: vercel-composition-patterns',
  'description:',
  '  Composition patterns for components that grow. Use when a component has',
  '  too many boolean props, or when building a reusable component library.',
  'license: MIT',
  'metadata:',
  '  author: sample',
  "  version: '1.0.0'",
  '---',
  '',
  '# Composition patterns',
  '',
  'Prefer compound components to boolean props.',
  ''
].join('\n')

describe('multi-line front matter values', () => {
  it('reads a plain value that starts on the line after the key', () => {
    const { data } = parseFrontmatter(VERCEL_STYLE)
    assert.equal(
      data.description,
      'Composition patterns for components that grow. Use when a component has too many boolean props, or when building a reusable component library.'
    )
    assert.deepEqual(data.metadata, { author: 'sample', version: '1.0.0' })
    assert.equal(data.license, 'MIT')
  })

  it('folds plain and quoted continuation lines, a blank line kept as a line break', () => {
    assert.equal(read('description: one\n  two\n\n  three\nname: x').description, 'one two\nthree')
    assert.equal(read('description: "a: b\n  c"').description, 'a: b c')
    assert.equal(read("description: 'it''s\n  here'").description, "it's here")
  })

  it('reads folded block scalars with each chomping indicator', () => {
    assert.equal(read('description: >\n  one\n  two\nname: x').description, 'one two\n')
    assert.equal(read('description: >-\n  one\n  two\n\nname: x').description, 'one two')
    assert.equal(read('description: >+\n  one\n  two\n\nname: x').description, 'one two\n\n')
    assert.equal(
      read('description: >\n  a\n  b\n\n  c\n    * item\n\n    * item\n  d').description,
      'a b\nc\n  * item\n\n  * item\nd\n'
    )
  })

  it('reads literal block scalars with each chomping indicator and an indentation digit', () => {
    assert.equal(read('description: |\n  one\n  two\n\n  three').description, 'one\ntwo\n\nthree\n')
    assert.equal(read('description: |-\n  one\n   two').description, 'one\n two')
    assert.equal(read('description: |+\n  one\n\nname: x').description, 'one\n\n')
    assert.equal(read('description: |2\n    one\n  two').description, '  one\ntwo\n')
    assert.equal(read('description: >- # a comment\n  one\n  two').description, 'one two')
  })

  it('reads block scalars inside the nested map', () => {
    assert.deepEqual(read('metadata:\n  title: >-\n    one\n    two\n  tags: a, b').metadata, {
      title: 'one two',
      tags: 'a, b'
    })
  })

  it('still refuses what a YAML parser would misread or reject', () => {
    assert.throws(() => read('description:\n  Use for: things'), FrontmatterError)
    assert.throws(() => read('description: one\n  see #12'), FrontmatterError)
    assert.throws(() => read('description: |\n    one\n  two'), /less indented/)
    assert.throws(() => read('description: one\n  # note\n  two'), /comment inside/)
    assert.throws(() => read('metadata:\n  a: 1\n  a: 2'), /duplicate key/)
  })
})

describe('installing a skill with a multi-line description', () => {
  it('installs vercel-composition-patterns from a vendor-style folder with --scope project', () => {
    const box = sandbox()
    try {
      const vendor = path.join(box.dir, 'agent-skills')
      const dir = path.join(vendor, 'skills', 'composition-patterns')
      mkdirSync(dir, { recursive: true })
      writeFileSync(path.join(dir, 'SKILL.md'), VERCEL_STYLE)
      const other = path.join(vendor, 'skills', 'other-skill')
      mkdirSync(other, { recursive: true })
      writeFileSync(path.join(other, 'SKILL.md'), '---\nname: other-skill\ndescription: Not asked for.\n---\n\nBody.\n')
      const args = ['install', vendor, '--skills', 'vercel-composition-patterns', '--scope', 'project']
      const result = cli([...args, '--target', 'claude', '--no-detect'], { env: box.env, cwd: box.project })
      assert.equal(result.code, 0, result.out)
      assert.doesNotMatch(result.out, /unreadable SKILL\.md/)
      const installed = path.join(box.project, '.claude/skills/vercel-composition-patterns/SKILL.md')
      assert.equal(readFileSync(installed, 'utf8'), VERCEL_STYLE)
      assert.throws(() => readFileSync(path.join(box.project, '.claude/skills/other-skill/SKILL.md')), /ENOENT/)
    } finally {
      box.cleanup()
    }
  })
})
