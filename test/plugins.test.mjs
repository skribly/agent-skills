/*
 * Tests of the plugin manifests and the install without npm: each manifest holds the fields its vendor documents
 * (Claude Code plugin and marketplace, which Codex also reads, Codex plugin, Gemini CLI extension) with the package
 * version, the package description names as many agents as `--target all` installs for (TARGETS), `claude plugin
 * validate` passes when the claude CLI is installed, the npm pack list that npx github: installs carries the CLI and
 * the skills, a CLI run from a package folder copies skills instead of linking, and a .devin-plugin/ folder is
 * refused (ADR 0002).
 */

import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { cpSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { describe, it } from 'node:test'
import { TARGETS } from '../cli/lib/adapters.mjs'
import { MARKETPLACE, PLUGIN_FILES, pluginProblems } from '../cli/lib/plugins.mjs'
import { REPO, sandbox } from './helpers.mjs'

const read = (rel) => JSON.parse(readFileSync(path.join(REPO, rel), 'utf8'))
const pkg = read('package.json')
const KEBAB = /^[a-z0-9]+(-[a-z0-9]+)*$/
const relative = (p) => typeof p === 'string' && (p === '.' || p.startsWith('./')) && !p.split('/').includes('..')
const only = (object, allowed, where) => {
  for (const key of Object.keys(object)) assert.ok(allowed.includes(key), `${where}: ${key} is not a documented field`)
}

const CLAUDE_PLUGIN_FIELDS = [
  '$schema',
  'name',
  'displayName',
  'version',
  'description',
  'author',
  'homepage',
  'repository',
  'license',
  'keywords',
  'metadata',
  'defaultEnabled',
  'dependencies',
  'userConfig',
  'skills',
  'commands',
  'agents',
  'hooks',
  'mcpServers',
  'lspServers',
  'outputStyles'
]
const CLAUDE_ENTRY_FIELDS = [...CLAUDE_PLUGIN_FIELDS, 'source', 'category', 'tags', 'strict']
const RESERVED_MARKETPLACES = [
  'claude-code-marketplace',
  'claude-code-plugins',
  'claude-plugins-official',
  'anthropic-marketplace',
  'anthropic-plugins',
  'agent-skills',
  'anthropic-agent-skills',
  'claude-community',
  'claude-plugins-community',
  'inline',
  'builtin',
  'skills-dir',
  'synced'
]
const CODEX_INTERFACE = [
  'displayName',
  'shortDescription',
  'longDescription',
  'developerName',
  'category',
  'capabilities',
  'websiteURL',
  'privacyPolicyURL',
  'termsOfServiceURL',
  'defaultPrompt',
  'brandColor',
  'composerIcon',
  'logo'
]

describe('plugin manifests', () => {
  it('every manifest exists and carries the package version', () => {
    for (const rel of PLUGIN_FILES) assert.ok(existsSync(path.join(REPO, rel)), rel)
    assert.equal(readFileSync(path.join(REPO, 'VERSION'), 'utf8').trim(), pkg.version)
    for (const rel of [
      '.claude-plugin/plugin.json',
      '.codex-plugin/plugin.json',
      'gemini-extension.json',
      '.cursor-plugin/plugin.json'
    ])
      assert.equal(read(rel).version, pkg.version, rel)
  })

  it('the description names as many agents as the installer covers', () => {
    assert.ok(
      pkg.description.includes(`one installer for ${TARGETS.length} coding agents`),
      `package.json description should say "one installer for ${TARGETS.length} coding agents"`
    )
  })

  it('refuses a .devin-plugin/ folder (ADR 0002) and has none', () => {
    assert.equal(existsSync(path.join(REPO, '.devin-plugin')), false)
    assert.deepEqual(
      pluginProblems(REPO, read('skills.json')).errors.filter((e) => e.includes('devin')),
      []
    )
    const box = sandbox()
    try {
      writeFileSync(path.join(box.dir, 'package.json'), JSON.stringify(pkg))
      mkdirSync(path.join(box.dir, '.devin-plugin'))
      writeFileSync(path.join(box.dir, '.devin-plugin', 'plugin.json'), '{"name":"agent-skills"}\n')
      const errors = pluginProblems(box.dir, read('skills.json')).errors
      assert.ok(
        errors.some((e) => /^\.devin-plugin\/ is refused by ADR 0002/.test(e)),
        errors.join('\n')
      )
    } finally {
      box.cleanup()
    }
  })

  it('.claude-plugin/plugin.json has the documented fields of a Claude Code plugin', () => {
    const p = read('.claude-plugin/plugin.json')
    only(p, CLAUDE_PLUGIN_FIELDS, 'plugin.json')
    assert.match(p.name, KEBAB)
    assert.doesNotMatch(p.name, /^(claude|anthropic|anthropics|cc-plugin)-/)
    assert.equal(typeof p.author?.name, 'string')
    assert.doesNotThrow(() => new URL(p.homepage))
    assert.ok(Array.isArray(p.keywords) && p.keywords.every((k) => typeof k === 'string'))
    assert.ok(existsSync(path.join(REPO, 'skills')), 'the default skills/ folder is scanned')
  })

  it('.claude-plugin/marketplace.json lists the repository root as the plugin', () => {
    const m = read('.claude-plugin/marketplace.json')
    only(m, ['$schema', 'name', 'owner', 'plugins', 'description', 'version', 'metadata'], 'marketplace.json')
    assert.equal(m.name, MARKETPLACE)
    assert.match(m.name, /^[A-Za-z0-9][A-Za-z0-9._-]*$/)
    assert.ok(!RESERVED_MARKETPLACES.includes(m.name), `${m.name} is a reserved marketplace name`)
    assert.ok(m.owner?.name)
    assert.equal(m.plugins.length, 1)
    const [entry] = m.plugins
    only(entry, CLAUDE_ENTRY_FIELDS, 'marketplace entry')
    assert.equal(entry.name, read('.claude-plugin/plugin.json').name, 'entry name and manifest name agree')
    assert.ok(relative(entry.source), 'a relative source starts with ./ and stays inside')
    assert.equal(entry.version, undefined, 'the version lives in plugin.json only')
  })

  it('.codex-plugin/plugin.json has the documented fields of a Codex plugin', () => {
    const p = read('.codex-plugin/plugin.json')
    assert.match(p.name, KEBAB)
    assert.ok(relative(p.skills) && existsSync(path.join(REPO, p.skills)))
    only(p.interface, CODEX_INTERFACE, 'interface')
    const [entry] = read('.claude-plugin/marketplace.json').plugins
    assert.equal(entry.name, p.name, 'Codex reads the plugin from the Claude marketplace file')
  })

  it('.cursor-plugin/plugin.json has the documented fields of a Cursor Plugin and loads no dictionary file as a rule', () => {
    const p = read('.cursor-plugin/plugin.json')
    only(
      p,
      [
        'name',
        'description',
        'version',
        'author',
        'homepage',
        'repository',
        'license',
        'keywords',
        'logo',
        'rules',
        'agents',
        'skills',
        'commands',
        'hooks',
        'mcpServers',
        'variables'
      ],
      'cursor'
    )
    assert.match(p.name, /^[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?$/)
    assert.equal(p.version, pkg.version)
    only(p.author, ['name', 'email'], 'cursor author')
    assert.ok(relative(p.skills) && existsSync(path.join(REPO, p.skills)))
    assert.ok(existsSync(path.join(REPO, p.logo)) && !p.logo.split('/').includes('..'))
    assert.deepEqual(p.rules, [], 'without an explicit list Cursor would load rules/ (the dictionary) as rules')
  })

  it('.antigravity-plugin/plugin.json follows the Antigravity schema and no dictionary file sits where rules load', () => {
    const p = read('.antigravity-plugin/plugin.json')
    only(
      p,
      [
        '$schema',
        'name',
        'displayName',
        'description',
        'version',
        'disabled',
        'logo',
        'suggestedPrompts',
        'skills',
        'author',
        'homepage',
        'repository',
        'license',
        'keywords',
        'extensions'
      ],
      'antigravity'
    )
    assert.match(p.name, KEBAB)
    assert.doesNotMatch(p.displayName, /^(Antigravity|Gemini|Claude|Cursor)/)
    assert.equal(p.version, pkg.version)
    assert.ok(p.suggestedPrompts.length <= 3)
    only(p.author, ['name', 'email', 'url'], 'antigravity author')
    assert.ok(existsSync(path.join(REPO, p.logo)))
    const loose = readdirSync(path.join(REPO, 'rules'), { withFileTypes: true }).filter((e) => !e.isDirectory())
    assert.deepEqual(
      loose.map((e) => e.name),
      [],
      'a file directly in rules/ would load as an Antigravity rule'
    )
  })

  it('gemini-extension.json is named after the package and loads no context file', () => {
    const g = read('gemini-extension.json')
    only(
      g,
      ['name', 'version', 'description', 'mcpServers', 'contextFileName', 'excludeTools', 'settings', 'themes'],
      'gemini'
    )
    assert.equal(g.name, pkg.name)
    assert.match(g.name, KEBAB)
    assert.equal(g.contextFileName, undefined)
    assert.ok(!existsSync(path.join(REPO, 'GEMINI.md')), 'a GEMINI.md at the root would load into every session')
  })

  it('claude plugin validate passes when the claude CLI is installed', (t) => {
    const box = sandbox()
    try {
      if (spawnSync('claude', ['--version'], { env: box.env }).status !== 0) return t.skip('claude CLI not installed')
      const r = spawnSync('claude', ['plugin', 'validate', REPO], { env: box.env, encoding: 'utf8', timeout: 60000 })
      assert.equal(r.status, 0, r.stdout + r.stderr)
      assert.match(r.stdout + r.stderr, /Validation passed/)
    } finally {
      box.cleanup()
    }
  })
})

describe('install without npm', () => {
  it('the package that npx github: installs carries the CLI, the launchers and the skills', () => {
    const r = spawnSync('npm', ['pack', '--dry-run', '--json', '--ignore-scripts'], {
      cwd: REPO,
      encoding: 'utf8',
      shell: process.platform === 'win32'
    })
    assert.equal(r.status, 0, r.stderr)
    const files = JSON.parse(r.stdout)[0].files.map((f) => f.path)
    for (const f of [pkg.bin['agent-skills'], 'bin/agent-skills', 'skills.json', 'skills/task/SKILL.md', 'VERSION'])
      assert.ok(files.includes(f), f)
    assert.ok(!files.some((f) => f.startsWith('test/') || f.startsWith('.docs/')))
  })

  it('a CLI run from a package folder copies skills instead of linking into it', () => {
    const box = sandbox()
    try {
      const copy = path.join(box.dir, 'npx', 'node_modules', 'agent-skills')
      for (const part of ['cli', 'shared', 'templates', 'schema', 'package.json', 'skills/task'])
        cpSync(path.join(REPO, part), path.join(copy, part), { recursive: true })
      const r = spawnSync(
        process.execPath,
        [path.join(copy, 'cli', 'agent-skills.mjs'), 'install', '--target', 'claude', '--skills', 'task'],
        { env: box.env, encoding: 'utf8' }
      )
      assert.equal(r.status, 0, r.stdout + r.stderr)
      const installed = path.join(box.home, '.claude', 'skills', 'task')
      assert.ok(!lstatSync(installed).isSymbolicLink() && existsSync(path.join(installed, 'SKILL.md')))
    } finally {
      box.cleanup()
    }
  })
})
