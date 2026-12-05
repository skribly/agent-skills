/*
 * A project's agent-skills setup as one file: `project export` gathers the hand-kept part of .skribly/ (the project
 * profile project.json, the skill switches agent-skills.json, the record of generated agent files agent-files.json
 * and the confirmed lessons lessons.md) into a JSON bundle { format: "agent-skills-project", version: 1, files }, and
 * `project import <bundle>` writes the same files into another project, so a fresh clone or a second machine gets the
 * same .skribly/ set (then `init` installs the skills it names). Only those four names are read or written, each at
 * most 1 MB, the JSON ones must be objects, every path is checked to stay inside the project (symbolic links
 * refused), a file that differs is kept unless --force, and --dry-run writes nothing. Derived files
 * (project.detected.json), findings and anything else in .skribly/ stay out of the bundle. The import summary speaks
 * the language of `--lang` (cli/lang/<lang>/project.json); the bundle problems stay English.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { insideProject } from './json-file.mjs'
import { text } from './lang.mjs'

export const BUNDLE_FORMAT = 'agent-skills-project'
export const BUNDLE_FILES = ['project.json', 'agent-skills.json', 'agent-files.json', 'lessons.md']
const MAX_BYTES = 1024 * 1024

function fileProblem(name, text) {
  if (!BUNDLE_FILES.includes(name)) return `${name} is not part of a project bundle (${BUNDLE_FILES.join(', ')})`
  if (typeof text !== 'string') return `${name} is not text`
  if (Buffer.byteLength(text) > MAX_BYTES) return `${name} is over 1 MB`
  if (name.endsWith('.json')) {
    try {
      const value = JSON.parse(text)
      if (!value || typeof value !== 'object' || Array.isArray(value)) return `${name} is not a JSON object`
    } catch (error) {
      return `${name} is not valid JSON (${error.message})`
    }
  }
  return null
}

export function exportProject(root) {
  const files = {}
  for (const name of BUNDLE_FILES) {
    const rel = `.skribly/${name}`
    const file = insideProject(root, rel)
    if (!existsSync(file)) continue
    const text = readFileSync(file, 'utf8')
    const problem = fileProblem(name, text)
    if (problem) throw new Error(`${rel}: ${problem.slice(name.length + 1)}; fix it before exporting`)
    files[name] = text
  }
  if (!Object.keys(files).length) throw new Error(`no .skribly/ setup in ${root}; run agent-skills init first`)
  return { format: BUNDLE_FORMAT, version: 1, files }
}

export function bundleProblems(bundle) {
  if (!bundle || typeof bundle !== 'object' || Array.isArray(bundle)) return ['the bundle is not a JSON object']
  const out = []
  if (bundle.format !== BUNDLE_FORMAT) out.push(`format must be "${BUNDLE_FORMAT}"`)
  if (bundle.version !== 1) out.push('version must be 1')
  if (!bundle.files || typeof bundle.files !== 'object' || Array.isArray(bundle.files))
    return [...out, 'files must be an object']
  for (const [name, text] of Object.entries(bundle.files)) {
    const problem = fileProblem(name, text)
    if (problem) out.push(problem)
  }
  return out
}

export function importProject(root, bundle, { force = false, dryRun = false } = {}) {
  const problems = bundleProblems(bundle)
  if (problems.length) throw new Error(`not a project bundle: ${problems.join('; ')}; nothing was written`)
  const results = []
  for (const name of BUNDLE_FILES) {
    if (!(name in bundle.files)) continue
    const rel = `.skribly/${name}`
    const file = insideProject(root, rel)
    const text = bundle.files[name]
    const current = existsSync(file) ? readFileSync(file, 'utf8') : null
    const action = current === text ? 'same' : current === null ? 'create' : force ? 'replace' : 'keep'
    results.push({ file: rel, action })
  }
  if (!dryRun)
    for (const r of results.filter((x) => x.action === 'create' || x.action === 'replace')) {
      const file = insideProject(root, r.file)
      mkdirSync(path.dirname(file), { recursive: true })
      writeFileSync(file, bundle.files[path.basename(r.file)])
    }
  return results
}

export function formatImport(results, { dryRun = false, say = text('en') } = {}) {
  const verb = {
    create: say(dryRun ? 'bundle.wouldCreate' : 'bundle.created'),
    replace: say(dryRun ? 'bundle.wouldReplace' : 'bundle.replaced'),
    same: say('bundle.same'),
    keep: say('bundle.keep')
  }
  return [...results.map((r) => `${verb[r.action]}: ${r.file}`), say(dryRun ? 'bundle.dry' : 'bundle.next')].join('\n')
}
