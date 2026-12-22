#!/usr/bin/env node
/*
 * validate-skills.mjs: runs the reference validator of the Agent Skills specification, `skills-ref validate`
 * (https://github.com/agentskills/agentskills, folder skills-ref; a Python 3.11+ tool, see ADR 0001 and
 * .docs/reference/adapters.md for the pinned commit and the install command), on every skills/<name>/ folder that
 * holds a SKILL.md. The local check needs nothing else: `agent-skills manifest --check` enforces the same limits in
 * Node, so when the validator is not installed this script says so and exits 0; with --require (CI) it exits 1.
 * The validator is found by the SKILLS_REF environment variable (an absolute path), else on PATH; PATH entries that
 * are empty, relative or inside this repository are not searched (shared/scripts/launch.mjs).
 * Usage: node .tools/validate-skills.mjs [--skills <dir>] [--require] [--help]
 * Exit codes: 0 every skill valid (or validator missing without --require), 1 a skill failed or the validator is
 * missing with --require, 2 usage error. Zero dependencies, Node 20+.
 */
import { existsSync, readdirSync, realpathSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { findProgram, runSync } from '../shared/scripts/launch.mjs'

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const INSTALL =
  'python3 -m venv <dir> && <dir>/bin/pip install "skills-ref @ git+https://github.com/agentskills/agentskills@<commit>#subdirectory=skills-ref" (commit: .docs/reference/adapters.md)'

const HELP = `validate-skills: run the Agent Skills reference validator (skills-ref) on every skill

Usage: node .tools/validate-skills.mjs [--skills <dir>] [--require]
  --skills <dir>  folder holding the skill folders (default: skills/ of this repository)
  --require       exit 1 when skills-ref is not installed (CI)
The validator is SKILLS_REF (absolute path) or skills-ref on PATH. Install: ${INSTALL}`

export function parse(argv) {
  const opts = { skills: path.join(REPO, 'skills'), require: false }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a === '--help' || a === '-h') opts.help = true
    else if (a === '--require') opts.require = true
    else if (a === '--skills' && argv[i + 1]) opts.skills = path.resolve(argv[++i])
    else throw new Error(`unknown argument ${a}`)
  }
  return opts
}

export function locate(env = process.env) {
  const fromEnv = env.SKILLS_REF
  if (fromEnv) return path.isAbsolute(fromEnv) ? findProgram(fromEnv, { env, project: REPO }) : null
  return findProgram('skills-ref', { env, cwd: REPO, project: REPO })
}

export function skillDirs(base) {
  return readdirSync(base, { withFileTypes: true })
    .filter((e) => e.isDirectory() && existsSync(path.join(base, e.name, 'SKILL.md')))
    .map((e) => path.join(base, e.name))
    .sort()
}

function main(argv) {
  let opts
  try {
    opts = parse(argv)
  } catch (error) {
    console.error(`validate-skills: ${error.message}`)
    return 2
  }
  if (opts.help) {
    console.log(HELP)
    return 0
  }
  if (!existsSync(opts.skills)) {
    console.error(`validate-skills: no folder ${opts.skills}`)
    return 2
  }
  const bin = locate()
  if (!bin) {
    const where = process.env.SKILLS_REF ? `SKILLS_REF=${process.env.SKILLS_REF} is not an absolute, runnable file` : 'skills-ref is not on PATH'
    console.log(`validate-skills: the reference validator is not installed (${where}).`)
    console.log('  `agent-skills manifest --check` enforces the same limits in Node; CI runs the validator.')
    console.log(`  Install: ${INSTALL}`)
    return opts.require ? 1 : 0
  }
  const failed = []
  const dirs = skillDirs(opts.skills)
  for (const dir of dirs) {
    const r = runSync(bin, ['validate', dir], { encoding: 'utf8', cwd: REPO })
    if (r.error || r.status !== 0) {
      failed.push(path.basename(dir))
      const text = r.error ? r.error.message : `${r.stdout}${r.stderr}`.trim()
      console.log(`FAIL ${path.basename(dir)}\n${text.replace(/^/gm, '  ')}`)
    }
  }
  if (failed.length) {
    console.log(`validate-skills: ${failed.length} of ${dirs.length} skills failed skills-ref validate`)
    return 1
  }
  console.log(`validate-skills: ${dirs.length} skills pass skills-ref validate (${bin})`)
  return 0
}

const isMain = () => {
  try {
    return realpathSync(process.argv[1] ?? '') === realpathSync(fileURLToPath(import.meta.url))
  } catch {
    return false
  }
}
if (isMain()) process.exitCode = main(process.argv.slice(2))
