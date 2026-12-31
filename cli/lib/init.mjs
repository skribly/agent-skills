/*
 * agent-skills init: one command that fits the skills to a project. It detects the stack, commands and conventions
 * into .skribly/project.json (values set by hand are kept), works out the stack tags, installs in project scope only
 * the skills that fit (general skills, skills whose metadata.stacks share a tag with the project, and the ones enabled
 * by hand in .skribly/agent-skills.json, minus the ones disabled there) for every agent the person uses (the common
 * agents when none is found), records them with content hashes in skills-lock.json, writes the READMEs of .tasks/plans
 * and .tasks/specs, keeps the docs index of docs-index.mjs in AGENTS.md (each detected framework with its version and
 * matching docs; skipped with docsIndex: false), names the official vendor skills that fit the stack
 * (vendor-skills.mjs; never installed by init), offers the official MCP server of each detected framework and adds it
 * to the agents' project MCP config only with mcp: true (framework-mcp.mjs), and returns a short summary. A second
 * run on an unchanged project writes nothing. Every path it writes is checked to stay inside the project.
 */
import { statSync } from 'node:fs'
import path from 'node:path'
import {
  detectText,
  formatResult,
  PROFILE_PATH,
  translateKind,
  translateReason,
  updateProfile
} from '../../shared/scripts/project.mjs'
import { FOLDERS, writeTaskFolders } from '../../skills/project/scripts/tasks-folders.mjs'
import { agentsInUse, fits, insideProject, projectTags, readSettings, SETTINGS_PATH } from './fit.mjs'
import { install, resolveTargetList } from './installer.mjs'
import { homeDir, REPO } from './paths.mjs'
import { loadSkills } from './skills.mjs'
import { DEFAULT_TARGETS } from './adapters.mjs'
import { DOCS_INDEX_FILE, writeDocsIndex } from './docs-index.mjs'
import { formatVendorSkills, vendorSkills } from './vendor-skills.mjs'
import { addFrameworkMcp, formatMcpOffers, frameworkMcp } from './framework-mcp.mjs'
import { listingTokens } from './tokens.mjs'
import { fail, text } from './lang.mjs'

export function projectRoot(project, env = process.env) {
  const root = path.resolve(project || process.cwd())
  let isDir = false
  try {
    isDir = statSync(root).isDirectory()
  } catch {}
  if (!isDir) throw fail('error.projectNotFound', { path: root })
  if (root === path.resolve(homeDir(env))) throw fail('error.projectHome')
  return root
}

export function chooseTargets(agents, { root, env }) {
  if (agents) return { targets: resolveTargetList(agents).targets, source: { key: 'chosen' } }
  const found = agentsInUse({ project: root, env })
  if (found.length) return { targets: found.map((a) => a.id), source: { key: 'found', found } }
  return { targets: [...DEFAULT_TARGETS], source: { key: 'common' } }
}

function sourceText({ key, found = [] }, t) {
  const list = found.length
    ? found.map((a) => `${a.id} (${t(`init.why.${a.reason}`)})`).join(', ')
    : DEFAULT_TARGETS.join(', ')
  return t(`init.source.${key}`, { list })
}

const needsText = (stacks, t) => t('init.needs', { stacks: stacks.join(t('init.or')) })

export function init({
  repo = REPO,
  project,
  agents,
  dryRun = false,
  docsIndex = true,
  mcp = false,
  env = process.env
} = {}) {
  const root = projectRoot(project, env)
  const paths = [PROFILE_PATH, SETTINGS_PATH, ...FOLDERS.map(([target]) => target), '.claude', '.agents']
  for (const rel of docsIndex ? [...paths, DOCS_INDEX_FILE] : paths)
    if (!insideProject(root, rel)) throw fail('error.outsideLink', { file: rel })
  const settings = readSettings(root)
  const docs = docsIndex ? writeDocsIndex(root, { dryRun }) : null
  const profile = updateProfile(root, { dryRun })
  const { tags } = projectTags(root, profile.profile)
  const all = loadSkills(repo)
  const known = new Set(all.map((s) => s.name))
  const chosen = all.filter(
    (s) => (fits(s, tags) || settings.enabled.includes(s.name)) && !settings.disabled.includes(s.name)
  )
  const left = all.filter((s) => !chosen.includes(s))
  const { targets, source } = chooseTargets(agents, { root, env })
  const installed = install({
    repo,
    targets,
    scope: 'project',
    project: root,
    skills: chosen.map((s) => s.name),
    dryRun,
    env
  })
  const folders = writeTaskFolders(root, { dryRun })
  const foldersChanged = folders.result.filter((r) => r.action !== 'kept').length
  const mcpOffers = frameworkMcp(root)
  const mcpWritten = mcp && mcpOffers.length ? addFrameworkMcp(root, mcpOffers, targets, { dryRun }) : null
  const mcpChanged = (mcpWritten || []).filter((w) => w.added?.length).length
  return {
    root,
    dryRun,
    tags,
    targets,
    agentsSource: sourceText(source, text('en')),
    agentsFrom: source,
    profile,
    skills: chosen.map((s) => s.name),
    listingTokens: chosen.reduce((sum, s) => sum + listingTokens(s), 0),
    leftOut: left.map((s) => ({
      name: s.name,
      why: settings.disabled.includes(s.name) ? 'disabled' : needsText(s.stacks, text('en')),
      ...(settings.disabled.includes(s.name) ? {} : { needs: s.stacks })
    })),
    unknownSettings: [...settings.enabled, ...settings.disabled].filter((n) => !known.has(n)),
    install: installed,
    folders,
    vendorSkills: vendorSkills(root, { targets }),
    mcp: { offers: mcpOffers, written: mcpWritten },
    docsIndex: docs && {
      file: DOCS_INDEX_FILE,
      action: docs.action,
      frameworks: docs.entries.map((e) => ({ name: e.label, version: e.version, source: e.source }))
    },
    changed:
      installed.changed +
      foldersChanged +
      (profile.pending ? 1 : 0) +
      (docs && docs.action !== 'kept' ? 1 : 0) +
      mcpChanged,
    skipped: installed.skipped
  }
}

export function formatInit(r, t = text('en'), lang = 'en') {
  const say = detectText(lang)
  const p = r.profile.profile
  const c = p.commands || {}
  const cv = p.conventions || {}
  const rel = (f) => path.relative(r.root, f).split(path.sep).join('/')
  const out = [t('init.title', { dry: r.dryRun ? t('init.dry') : '', root: r.root }), '']
  out.push(
    t('init.found', {
      stack: [...(p.languages || []), ...(p.frameworks || [])].join(', ') || t('init.noStack'),
      pm: p.packageManager ? ` · ${p.packageManager}` : '',
      tags: r.tags.join(', ') || t('init.none')
    })
  )
  const commands = Object.entries(c)
    .filter(([k]) => ['install', 'test', 'lint', 'typecheck', 'build', 'dev'].includes(k))
    .map(([k, v]) => `${k} \`${v}\``)
  out.push(t('init.commands', { list: commands.join(' · ') || t('init.noneDetected') }))
  const conventions = [
    cv.commitStyle && t('init.commits', { style: cv.commitStyle }),
    cv.commitLanguage && t('init.commitLanguage', { language: cv.commitLanguage }),
    cv.defaultBranch && t('init.base', { branch: cv.defaultBranch })
  ].filter(Boolean)
  out.push(t('init.conventions', { list: conventions.join(', ') || t('init.noneDetected') }))
  const profileLine = formatResult(r.profile, r.root, lang).split('\n')[0]
  out.push(
    t('init.profile', {
      line: profileLine,
      kept: r.profile.kept.length ? t('init.kept', { list: r.profile.kept.join(', ') }) : ''
    })
  )
  for (const k of r.profile.skipped || [])
    out.push(
      t('init.profileSkipped', {
        kind: translateKind(k.kind, say),
        path: JSON.stringify(k.path),
        reason: translateReason(k.reason, say)
      })
    )
  out.push(t('init.agents', { list: r.targets.join(', '), source: sourceText(r.agentsFrom, t) }))
  const added = r.install.lines.filter((l) => l.startsWith('+') || l.startsWith('~')).length
  out.push(
    t('init.skills', {
      count: r.skills.length,
      added: added ? t(r.dryRun ? 'init.wouldAdd' : 'init.added', { count: added }) : t('init.upToDate'),
      skipped: r.skipped ? t('init.othersWrote', { count: r.skipped }) : ''
    })
  )
  if (r.skills.length) out.push(t('init.listing', { count: Math.round(r.listingTokens / 100) * 100 }))
  if (r.leftOut.length)
    out.push(
      t('init.leftOut', {
        count: r.leftOut.length,
        list: r.leftOut.map((s) => `${s.name} (${s.needs ? needsText(s.needs, t) : t('init.disabled')})`).join(', ')
      })
    )
  for (const l of r.install.lines.filter((x) => x.startsWith('!'))) out.push(`  ${l}`)
  for (const w of r.install.warnings) out.push(t('init.note', { text: w }))
  for (const n of r.unknownSettings) out.push(t('init.unknownSetting', { file: SETTINGS_PATH, name: n }))
  out.push(
    t('init.folders', {
      list: r.folders.result.map((f) => `${f.target} ${t(`init.folder.${f.action.replace(' ', '.')}`)}`).join(', '),
      hint: r.folders.ignored ? '' : t('init.gitignore')
    })
  )
  out.push(...formatVendorSkills(r.vendorSkills || [], t))
  out.push(...formatMcpOffers(r.mcp?.offers || [], r.mcp?.written, t))
  const docs = r.docsIndex
  if (docs && (docs.frameworks.length || docs.action !== 'kept')) {
    const action = docs.action === 'kept' ? 'kept' : `${r.dryRun ? 'would' : 'did'}.${docs.action}`
    out.push(
      t('init.docsIndex', {
        file: docs.file,
        state: t(`init.docs.${action}`),
        list: docs.frameworks.map((f) => `${f.name} ${f.version || '?'}`).join(', ') || t('init.docsNone')
      })
    )
  }
  out.push('')
  if (r.dryRun) out.push(t('init.dryResult', { count: r.changed }))
  else if (!r.changed) out.push(t('init.nothing'))
  else out.push(t('init.written', { count: r.changed }))
  out.push(t('init.next', { profile: rel(r.profile.file) }), t('init.undo', { root: JSON.stringify(r.root) }))
  return out.join('\n')
}
