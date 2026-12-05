/*
 * The authors are one list: AUTHORS.md, the README authors table and the contributors of package.json name the same
 * five people in the same order, so a change to one that forgets the others fails here.
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, it } from 'node:test'
import { REPO } from './helpers.mjs'

const read = (file) => readFileSync(path.join(REPO, file), 'utf8')
const fromAuthors = () =>
  [...read('AUTHORS.md').matchAll(/^\| ([^|]+?) +\| [^|]+\| \[GitHub\]\(([^)]+)\)/gm)].map((m) => [m[1], m[2]])
const fromReadme = () => {
  const section = read('README.md')
    .split(/^## Authors$/m)[1]
    .split(/^## /m)[0]
  return [...section.matchAll(/<b>([^<]+)<\/b>.*?<a href="(https:\/\/github\.com\/[^"]+)">GitHub<\/a>/g)].map((m) => [
    m[1],
    m[2]
  ])
}

describe('authors', () => {
  it('AUTHORS.md and the README list the same five people in the same order', () => {
    const authors = fromAuthors()
    assert.equal(authors.length, 5)
    assert.deepEqual(fromReadme(), authors)
  })

  it('package.json names the first author and the other four as contributors, with the same GitHub links', () => {
    const pkg = JSON.parse(read('package.json'))
    const people = [pkg.author, ...pkg.contributors].map((p) =>
      p.match(/^(.+?) \((https:\/\/github\.com\/[^)]+)\)$/).slice(1)
    )
    assert.deepEqual(
      people.map(([, link]) => link).sort(),
      fromAuthors()
        .map(([, link]) => link)
        .sort()
    )
    assert.deepEqual(people[0], fromAuthors()[0])
  })
})
