#!/usr/bin/env node
/*
 * agent-skills commit-msg hook: removes AI attribution lines from the commit message and nothing else.
 *  - "Co-authored-by:" trailers (all of them; keep human co-authors with
 *    `git config agent-skills.keepHumanCoauthors true`, then only AI ones are removed)
 *  - footers such as "Generated with Claude Code", "🤖 Generated with [Claude Code](...)", "Made with Cursor"
 * Comment lines and everything below the scissors line (git commit -v) are left untouched.
 * git is started by its absolute path found on PATH (never the working folder, never an empty, relative or in-project
 * entry), so a git.exe committed to the repository root is not run on Windows.
 */
'use strict'

const fs = require('fs')
const { execFileSync } = require('child_process')
const path = require('path')

const AI =
  /\b(claude|anthropic|codex|openai|chatgpt|gpt-?\d[\w.-]*|copilot|cursor|gemini|bard|opencode|windsurf|codeium|cascade|devin|aider|tabnine|codewhisperer|amazon q|jules|sourcegraph cody|cody|ai assistant|ai agent|llm|noreply@anthropic\.com)\b/i
const COAUTHOR = /^\s*co-authored-by\s*:/i
const FOOTER =
  /^[^\p{L}\p{N}]*(generated|created|written|made|authored|assisted|produced|co-?authored)\s+(with|by|using|via)\b/iu
const SCISSORS = /^# -+ >8 -+$/

function isAiCoauthor(line) {
  return AI.test(line)
}

function strip(message, options) {
  const keepHuman = Boolean(options && options.keepHumanCoauthors)
  const parts = message.split(/(?<=\n)/)
  const kept = []
  let removed = 0
  let below = false
  for (const part of parts) {
    const line = part.replace(/\r?\n$/, '')
    if (below || SCISSORS.test(line)) {
      below = true
      kept.push(part)
      continue
    }
    if (!line.startsWith('#')) {
      if (COAUTHOR.test(line) && (!keepHuman || isAiCoauthor(line))) {
        removed++
        continue
      }
      if (FOOTER.test(line) && AI.test(line)) {
        removed++
        continue
      }
    }
    kept.push(part)
  }
  if (!removed) return { message, removed }

  let end = kept.length
  while (end > 0 && (kept[end - 1].trim() === '' || kept[end - 1].startsWith('#'))) end--
  const body = kept.slice(0, end)
  const tail = kept.slice(end).filter((p, i, all) => p.trim() !== '' || (i > 0 && all[i - 1].trim() !== ''))
  const newline = message.includes('\r\n') ? '\r\n' : '\n'
  if (body.length && !/\n$/.test(body[body.length - 1])) body[body.length - 1] += newline
  return { message: body.join('') + tail.join(''), removed }
}

function real(p) {
  try {
    return fs.realpathSync.native(p)
  } catch {
    return path.resolve(p)
  }
}

function findGit() {
  const root = real(process.cwd())
  const win = process.platform === 'win32'
  const fold = (p) => (win ? p.toLowerCase() : p)
  for (const raw of String(process.env.PATH || '').split(path.delimiter)) {
    const dir = win ? raw.replace(/^"(.*)"$/, '$1') : raw
    if (!dir || !path.isAbsolute(dir)) continue
    const rel = path.relative(fold(root), fold(real(dir)))
    if (rel === '' || (rel !== '..' && !rel.startsWith('..' + path.sep) && !path.isAbsolute(rel))) continue
    for (const ext of win ? ['.exe', '.com'] : ['']) {
      const file = path.join(dir, 'git' + ext)
      try {
        if (fs.statSync(file).isFile()) return file
      } catch {
        continue
      }
    }
  }
  return null
}

function keepHumanCoauthors() {
  const git = findGit()
  if (!git) return false
  try {
    return (
      execFileSync(git, ['config', '--bool', 'agent-skills.keepHumanCoauthors'], {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore']
      }).trim() === 'true'
    )
  } catch {
    return false
  }
}

function main(file) {
  if (!file) return 0
  let original
  try {
    original = fs.readFileSync(file, 'utf8')
  } catch {
    return 0
  }
  const result = strip(original, { keepHumanCoauthors: keepHumanCoauthors() })
  if (result.removed) {
    fs.writeFileSync(file, result.message)
    process.stderr.write(`agent-skills: removed ${result.removed} AI attribution line(s) from the commit message\n`)
  }
  return 0
}

module.exports = { strip, isAiCoauthor }

if (require.main === module) process.exitCode = main(process.argv[2])
