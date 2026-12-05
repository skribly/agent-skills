/*
 * This file tests the technology map of the rule dictionary.
 * Every technology of rules.json is covered by a skill, a technology no skill covers is an error, the map counts
 * rules and line checks and names the vendor skill, every technology of the Skribly stack (Next.js 16, Hono, Astro 7,
 * Drizzle, pg-boss, Electron, PostgreSQL 18, Laravel 12, PHP 8.4) has rules, and `manifest --check --list` and
 * `manifest --technologies --json` print it (in Polish too).
 */

import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, it } from 'node:test'
import { text } from '../cli/lib/lang.mjs'
import { formatTechnologies, technologyMap, technologyProblems } from '../cli/lib/technologies.mjs'
import { cli, REPO } from './helpers.mjs'

const read = (file) => JSON.parse(readFileSync(path.join(REPO, file), 'utf8'))

describe('technology map', () => {
  it('covers every technology of the dictionary with at least one skill', () => {
    const index = read('rules.json')
    const map = technologyMap(read('skills.json'), index)
    assert.deepEqual(
      map.map((t) => t.tech),
      Object.keys(index.technologies).sort()
    )
    assert.deepEqual(technologyProblems(map), [])
    assert.equal(
      map.reduce((n, t) => n + t.rules, 0),
      index.count
    )
  })

  it('takes skills from the rules and from tags, and names an uncovered technology', () => {
    const manifest = { skills: [{ name: 'docker', tags: ['docker'], stacks: [] }] }
    const index = {
      technologies: {
        docker: [{ id: 'docker/a', check: 'x' }, { id: 'docker/b' }],
        go: [{ id: 'go/a', skill: 'backend-tests' }],
        infra: [{ id: 'infra/a' }]
      }
    }
    const map = technologyMap(manifest, index)
    assert.deepEqual(map[0], { tech: 'docker', name: 'Docker', rules: 2, checked: 1, skills: ['docker'] })
    assert.deepEqual(map[1].skills, ['backend-tests'])
    assert.equal(technologyProblems(map).length, 1)
    assert.match(technologyProblems(map)[0], /^rules\/infra: no skill covers Infrastructure/)
    assert.equal(formatTechnologies(map).at(-1), '3 technologies, 4 rules')
    assert.equal(formatTechnologies(map, text('pl')).at(-1), 'technologie: 3, reguły: 4')
    assert.match(formatTechnologies(map)[2], /· -$/)
  })

  it('lists every technology of the Skribly stack with rules, and the vendor skill where one exists', () => {
    const map = technologyMap(read('skills.json'), read('rules.json'))
    const want = ['nextjs', 'hono', 'astro', 'drizzle', 'pg-boss', 'electron', 'postgres', 'laravel', 'php']
    for (const tech of want) {
      const row = map.find((t) => t.tech === tech)
      assert.ok(row && row.rules > 0 && row.skills.length > 0, tech)
    }
    const versions = (tech) => read('rules.json').technologies[tech].map((r) => r.versions)
    for (const [tech, floor] of [
      ['nextjs', '16+'],
      ['astro', '7+'],
      ['postgres', '18+'],
      ['laravel', '12+'],
      ['php', '8.4+']
    ])
      assert.ok(versions(tech).includes(floor), `${tech} has a rule for ${floor}`)
    assert.equal(map.find((t) => t.tech === 'hono').vendor, 'honojs/skills')
    assert.equal(map.find((t) => t.tech === 'laravel').vendor, 'laravel/boost')
    assert.equal(map.find((t) => t.tech === 'drizzle').vendor, undefined)
  })

  it('prints the map from the command line', () => {
    const list = cli(['manifest', '--check', '--list'])
    assert.equal(list.code, 0)
    assert.match(list.stdout, /^vue \(Vue\): \d+ rules, \d+ checked · framework-guide · vendor vuejs-ai\/skills$/m)
    assert.match(list.stdout, /^docker \(Docker\): \d+ rules, \d+ checked · [a-z, -]+$/m)
    const json = cli(['manifest', '--technologies', '--json'])
    assert.equal(json.code, 0)
    assert.ok(JSON.parse(json.stdout).every((t) => t.skills.length > 0))
  })
})
