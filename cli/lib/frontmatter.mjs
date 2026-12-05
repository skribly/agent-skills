/*
 * Strict parser for the small YAML subset used in SKILL.md front matter:
 * top-level `key: scalar`, one level of nested maps (`metadata:`), plain / 'single' / "double" quoted scalars.
 * A value may run over several lines, as third-party skills write it: a plain or quoted value continued on more
 * indented lines (folded into one line, a blank line kept as a line break), a plain value that starts on the line
 * after `key:`, and the block scalars `|` (literal) and `>` (folded) with the chomping indicators `-` and `+` and an
 * optional indentation digit, read by the YAML 1.2 rules.
 * Plain scalars that a real YAML parser would misread (": ", " #", leading indicators) are rejected,
 * so every agent parses our files the same way.
 */

export class FrontmatterError extends Error {}

const BLOCK_HEADER = /^([|>])(?:([1-9])([+-])?|([+-])([1-9])?)?(?:[ \t]+#.*)?$/
const KEY_VALUE = /^([A-Za-z0-9_-]+):(?:[ \t]+(.*))?$/

function scalar(raw, where) {
  const value = raw.trim()
  if (value.startsWith('"')) {
    if (!value.endsWith('"') || value.length < 2)
      throw new FrontmatterError(`${where}: unterminated double-quoted string`)
    try {
      return JSON.parse(value.replace(/\n/g, '\\n'))
    } catch {
      throw new FrontmatterError(`${where}: invalid double-quoted string`)
    }
  }
  if (value.startsWith("'")) {
    if (!value.endsWith("'") || value.length < 2)
      throw new FrontmatterError(`${where}: unterminated single-quoted string`)
    return value.slice(1, -1).replace(/''/g, "'")
  }
  if (/^[[\]{}>|*&!%@`]/.test(value) || /^- /.test(value) || /^\? /.test(value))
    throw new FrontmatterError(`${where}: value starts with a YAML indicator; quote it`)
  if (/:\s/.test(value) || /:$/m.test(value))
    throw new FrontmatterError(`${where}: plain value contains ": "; quote it or rephrase`)
  if (/\s#/.test(value))
    throw new FrontmatterError(`${where}: plain value contains " #" (YAML comment); quote it or rephrase`)
  return value
}

const indentOf = (line) => line.match(/^[ \t]*/)[0].length
const blank = (line) => !line.trim()

function deeperLines(lines, start, parent) {
  let end = start
  for (let i = start; i < lines.length; i++) {
    if (blank(lines[i])) continue
    if (indentOf(lines[i]) <= parent) break
    end = i + 1
  }
  return end
}

function foldFlow(parts) {
  let out = ''
  let pending = 0
  for (const part of parts.map((p) => p.trim())) {
    if (!part) {
      pending++
      continue
    }
    if (out) out += pending ? '\n'.repeat(pending) : ' '
    out += part
    pending = 0
  }
  return out
}

function blockScalar(lines, start, parent, header) {
  const [, style, digitA, chompA, chompB, digitB] = header
  const chomp = chompA || chompB || ''
  const digit = digitA || digitB
  let end = start
  while (end < lines.length && (blank(lines[end]) || indentOf(lines[end]) > parent)) end++
  const raw = lines.slice(start, end)
  const first = raw.find((l) => !blank(l))
  const indent = digit ? parent + Number(digit) : first === undefined ? 0 : indentOf(first)
  const body = raw.map((line, k) => {
    if (blank(line) && line.length <= indent) return ''
    if (indentOf(line) < indent && !blank(line))
      throw new FrontmatterError(`front matter line ${start + k + 2}: less indented than the block above it`)
    return line.slice(indent)
  })
  let last = body.length
  while (last > 0 && body[last - 1] === '') last--
  const content = body.slice(0, last)
  const trailing = body.length - last
  const kind = (line) => (line === '' ? 'empty' : /^[ \t]/.test(line) ? 'more' : 'text')
  let text = ''
  content.forEach((line, k) => {
    text += line
    if (k === content.length - 1) return
    if (style === '|' || kind(line) !== 'text') return void (text += '\n')
    const after = kind(content[k + 1])
    const nextText = kind(content.slice(k + 1).find((l) => l !== '')) === 'text'
    if (after === 'text') text += ' '
    else if (after === 'more' || !nextText) text += '\n'
  })
  if (content.length === 0) text = chomp === '+' ? '\n'.repeat(trailing) : ''
  else if (chomp === '+') text += '\n'.repeat(trailing + 1)
  else if (chomp !== '-') text += '\n'
  return { value: text, next: end }
}

function readValue(lines, index, parent, rest, where) {
  const header = rest.match(BLOCK_HEADER)
  if (header) return blockScalar(lines, index + 1, parent, header)
  const end = deeperLines(lines, index + 1, parent)
  if (end === index + 1) return { value: scalar(rest, where), next: end }
  const more = lines.slice(index + 1, end)
  if (more.some((l) => /^\s*#/.test(l))) throw new FrontmatterError(`${where}: a comment inside a multi-line value`)
  return { value: scalar(foldFlow([rest, ...more]), where), next: end }
}

export function parseFrontmatter(text) {
  const source = String(text).replace(/^﻿/, '')
  const match = source.match(/^---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/)
  if (!match) throw new FrontmatterError('missing front matter (--- block at the top)')
  const lines = match[1].split(/\r?\n/)
  const data = {}
  let map = null
  let index = 0
  while (index < lines.length) {
    const line = lines[index]
    const where = `front matter line ${index + 2}`
    if (blank(line) || /^\s*#/.test(line)) {
      index++
      continue
    }
    const indent = indentOf(line)
    const kv = line.trim().match(KEY_VALUE)
    if (!kv) throw new FrontmatterError(`${where}: expected "key: value"`)
    const [, key, value] = kv
    const rest = (value ?? '').trim()
    if (indent === 0) {
      if (key in data) throw new FrontmatterError(`${where}: duplicate key "${key}"`)
      map = null
      if (!rest) {
        const next = lines.slice(index + 1).findIndex((l) => !blank(l) && !/^\s*#/.test(l))
        const child = next < 0 ? null : lines[index + 1 + next]
        if (child === null || indentOf(child) === 0 || KEY_VALUE.test(child.trim())) {
          data[key] = {}
          map = data[key]
          index++
          continue
        }
      }
      const read = readValue(lines, index, 0, rest, where)
      data[key] = read.value
      index = read.next
    } else {
      if (!map) throw new FrontmatterError(`${where}: unexpected indentation`)
      if (key in map) throw new FrontmatterError(`${where}: duplicate key "${key}"`)
      const read = readValue(lines, index, indent, rest, where)
      map[key] = read.value
      index = read.next
    }
  }
  return { data, body: source.slice(match[0].length) }
}
