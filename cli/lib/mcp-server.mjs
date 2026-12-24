/*
 * `agent-skills mcp`: a local MCP server over this skill catalogue, on stdin and stdout (one JSON-RPC message per
 * line, nothing else on stdout). Three read-only tools: list_skills (name, title and category, filtered by category,
 * target or a word), describe_skill (the manifest entry, the files and, on request, the instructions of one skill) and
 * validate_skill (one skill of the catalogue by name, or a skill folder of the project by path, against the limits
 * and the security scan of `manifest --check`). It writes no file, starts no program and opens no connection. A path
 * must lead to a folder inside the project after links are resolved, and a folder that holds a symbolic link is
 * refused, so the server reads nothing outside the project and this repository.
 * Written without the MCP SDK, so the library keeps zero runtime dependencies: the part of the protocol a server with
 * tools needs is initialize, ping, tools/list and tools/call. A wrong argument is answered as a tool error the model
 * can read and correct; an unknown method or tool is a JSON-RPC error. A line over 1 MB is refused without being kept.
 */

import { existsSync, readdirSync, realpathSync } from 'node:fs'
import path from 'node:path'
import { scanSkill } from './skill-scan.mjs'
import { CATEGORIES, loadSkill, NAME_RE, readManifest, readPackage, TARGET_IDS, validateSkill } from './skills.mjs'

export const PROTOCOLS = ['2025-11-25', '2025-06-18', '2024-11-05']
export const MAX_LINE = 1_000_000

const READ_ONLY = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false }
const NAME = { type: 'string', description: 'Skill name, for example "plan" (see list_skills)' }

export const TOOLS = [
  {
    name: 'list_skills',
    title: 'List skills',
    description:
      'Lists the skills of the agent-skills catalogue (name, title, category, invocation). Filter by category, by agent or by a word of the name, title, description or tags. Use describe_skill for the details of one.',
    inputSchema: {
      type: 'object',
      properties: {
        category: { type: 'string', enum: CATEGORIES, description: 'Only this category' },
        target: { type: 'string', enum: TARGET_IDS, description: 'Only skills that support this agent' },
        query: { type: 'string', maxLength: 200, description: 'Only skills that contain every word of this text' }
      },
      additionalProperties: false
    },
    annotations: READ_ONLY
  },
  {
    name: 'describe_skill',
    title: 'Describe a skill',
    description:
      'Describes one skill of the catalogue: when to use it, agents, stacks, tags, token estimate and files. With instructions set to true it also returns the text of SKILL.md.',
    inputSchema: {
      type: 'object',
      properties: {
        name: NAME,
        instructions: { type: 'boolean', description: 'Also return the instructions (default: false)' }
      },
      required: ['name'],
      additionalProperties: false
    },
    annotations: READ_ONLY
  },
  {
    name: 'validate_skill',
    title: 'Validate a skill',
    description:
      'Checks the SKILL.md of one skill and its folder: front matter, length limits, links, reference files and the security scan, by the rules of the agent-skills repository. Give either name (a skill of the catalogue) or path (a skill folder inside the project).',
    inputSchema: {
      type: 'object',
      properties: {
        name: NAME,
        path: { type: 'string', maxLength: 1000, description: 'Skill folder (or its SKILL.md) inside the project' }
      },
      additionalProperties: false
    },
    annotations: READ_ONLY
  }
]

class ArgumentError extends Error {}

function checkArguments(tool, args) {
  const { properties, required = [] } = tool.inputSchema
  for (const key of required) if (args[key] === undefined) throw new ArgumentError(`${key} is required`)
  for (const [key, value] of Object.entries(args)) {
    if (!Object.hasOwn(properties, key))
      throw new ArgumentError(`unknown argument ${key} (use ${Object.keys(properties).join(', ')})`)
    const rule = properties[key]
    if (typeof value !== rule.type) throw new ArgumentError(`${key} must be a ${rule.type}`)
    if (rule.enum && !rule.enum.includes(value))
      throw new ArgumentError(`${key} must be one of ${rule.enum.join(', ')}`)
    if (rule.maxLength && value.length > rule.maxLength)
      throw new ArgumentError(`${key} can have at most ${rule.maxLength} characters`)
  }
}

function listSkills(repo, { category, target, query }) {
  const wanted = (query ?? '').toLowerCase().split(/\s+/).filter(Boolean)
  const skills = readManifest(repo).skills.filter((s) => {
    if (category && s.category !== category) return false
    if (target && !s.targets.includes(target)) return false
    const words = [s.name, s.title, s.description, ...s.tags].join(' ').toLowerCase()
    return wanted.every((w) => words.includes(w))
  })
  return {
    count: skills.length,
    skills: skills.map(({ name, title, category: group, invocation }) => ({ name, title, category: group, invocation }))
  }
}

function catalogueEntry(repo, name) {
  const entry = NAME_RE.test(name) && readManifest(repo).skills.find((s) => s.name === name)
  if (!entry) throw new ArgumentError('no skill with this name in the catalogue (see list_skills)')
  return entry
}

const filesOf = (dir, rel = '') =>
  readdirSync(path.join(dir, rel), { withFileTypes: true })
    .flatMap((e) => {
      const file = rel ? `${rel}/${e.name}` : e.name
      return e.isDirectory() ? filesOf(dir, file) : [file]
    })
    .sort()

function describeSkill(repo, { name, instructions = false }) {
  const entry = catalogueEntry(repo, name)
  const dir = path.join(repo, 'skills', entry.name)
  const { version, body } = loadSkill(dir)
  return { ...entry, version, files: filesOf(dir), ...(instructions ? { instructions: body.trim() } : {}) }
}

function projectSkillDir(project, given) {
  const outside = 'path must lead to a skill folder (one with a SKILL.md) inside the project'
  const root = realpathSync(project)
  let real
  try {
    real = realpathSync(path.resolve(root, given))
  } catch {
    throw new ArgumentError(outside)
  }
  const dir = path.basename(real) === 'SKILL.md' ? path.dirname(real) : real
  const rel = path.relative(root, dir)
  const inside = rel !== '..' && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel)
  if (!inside || !existsSync(path.join(dir, 'SKILL.md'))) throw new ArgumentError(outside)
  if (scanSkill(dir).some((f) => f.rule === 'symlink'))
    throw new ArgumentError('the folder holds a symbolic link; replace it with the file to validate the skill')
  return dir
}

function validate(repo, project, args) {
  if ((args.name === undefined) === (args.path === undefined)) throw new ArgumentError('give either name or path')
  const own = args.name !== undefined
  const dir = own
    ? path.join(repo, 'skills', catalogueEntry(repo, args.name).name)
    : projectSkillDir(project, args.path)
  const skill = path.basename(dir)
  let errors
  try {
    errors = validateSkill(loadSkill(dir), own ? readPackage(repo) : undefined)
  } catch (error) {
    errors = [`${skill}/SKILL.md: ${error.message}`]
  }
  return { skill, valid: errors.length === 0, errors }
}

export function createServer({ repo, project = process.cwd(), version = '0.0.0' }) {
  const run = {
    list_skills: (args) => listSkills(repo, args),
    describe_skill: (args) => describeSkill(repo, args),
    validate_skill: (args) => validate(repo, project, args)
  }

  function call(params) {
    const tool = TOOLS.find((t) => t.name === params.name)
    if (!tool) return { error: { code: -32602, message: 'unknown tool' } }
    const args = params.arguments ?? {}
    try {
      if (typeof args !== 'object' || Array.isArray(args)) throw new ArgumentError('arguments must be an object')
      checkArguments(tool, args)
      const data = run[tool.name](args)
      return { result: { content: [{ type: 'text', text: JSON.stringify(data) }], structuredContent: data } }
    } catch (error) {
      const message =
        error instanceof ArgumentError ? error.message : `could not read the skill (${error.code ?? 'error'})`
      return { result: { content: [{ type: 'text', text: message }], isError: true } }
    }
  }

  const methods = {
    initialize: (params) => ({
      result: {
        protocolVersion: PROTOCOLS.includes(params.protocolVersion) ? params.protocolVersion : PROTOCOLS[0],
        capabilities: { tools: {} },
        serverInfo: { name: 'agent-skills', title: 'Agent Skills catalogue', version },
        instructions: 'Find a skill with list_skills, read it with describe_skill, check one with validate_skill.'
      }
    }),
    ping: () => ({ result: {} }),
    'tools/list': () => ({ result: { tools: TOOLS } }),
    'tools/call': call
  }

  return function answer(line) {
    let message
    try {
      message = JSON.parse(line)
    } catch {
      return { jsonrpc: '2.0', id: null, error: { code: -32700, message: 'not valid JSON' } }
    }
    const { id, method, params } = message ?? {}
    const idOk = typeof id === 'string' || typeof id === 'number'
    if (message?.jsonrpc === '2.0' && id === undefined && typeof method === 'string') return null
    if (message?.jsonrpc === '2.0' && idOk && method === undefined && ('result' in message || 'error' in message))
      return null
    if (message?.jsonrpc !== '2.0' || !idOk || typeof method !== 'string')
      return { jsonrpc: '2.0', id: idOk ? id : null, error: { code: -32600, message: 'not a JSON-RPC 2.0 request' } }
    if (!Object.hasOwn(methods, method))
      return { jsonrpc: '2.0', id, error: { code: -32601, message: 'method not found' } }
    if (params !== undefined && (params === null || typeof params !== 'object' || Array.isArray(params)))
      return { jsonrpc: '2.0', id, error: { code: -32602, message: 'params must be an object' } }
    return { jsonrpc: '2.0', id, ...methods[method](params ?? {}) }
  }
}

export function serve(answer, { input = process.stdin, output = process.stdout } = {}) {
  return new Promise((resolve) => {
    let parts = []
    let size = 0
    let tooLong = false
    const send = (message) => message && output.write(`${JSON.stringify(message)}\n`)
    const add = (piece) => {
      size += piece.length
      if (size > MAX_LINE) {
        tooLong = true
        parts = []
      } else parts.push(piece)
    }
    const finish = () => {
      const line = parts.join('').trim()
      if (tooLong) send({ jsonrpc: '2.0', id: null, error: { code: -32600, message: 'message too long' } })
      else if (line) send(answer(line))
      parts = []
      size = 0
      tooLong = false
    }
    input.setEncoding('utf8')
    input.on('data', (chunk) => {
      const pieces = chunk.split('\n')
      for (const [i, piece] of pieces.entries()) {
        add(piece)
        if (i < pieces.length - 1) finish()
      }
    })
    input.on('end', () => {
      finish()
      resolve()
    })
    input.on('error', () => resolve())
    output.on('error', () => resolve())
  })
}
