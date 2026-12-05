/*
 * Per-project skill switches: `project list` shows every skill with its stacks, whether it fits the project and
 * whether it is installed or disabled; `project disable <skills>` removes them from the project for every agent and
 * records them in .skribly/agent-skills.json so init leaves them out; `project enable <skills>` takes them off that
 * list, records them as wanted even when the stack does not call for them, and installs them for the project's agents.
 */
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { detectProfile, PROFILE_PATH } from '../../shared/scripts/project.mjs'
import { fits, projectTags, readSettings, writeSettings } from './fit.mjs'
import { chooseTargets, projectRoot } from './init.mjs'
import { install, readRecord, resolveTargetList, selectSkills, uninstall } from './installer.mjs'
import { REPO } from './paths.mjs'
import { text } from './lang.mjs'
import { loadSkills } from './skills.mjs'

const readProfile = (root) => {
  try {
    return JSON.parse(readFileSync(path.join(root, PROFILE_PATH), 'utf8'))
  } catch {
    return detectProfile(root)
  }
}

const installedHere = (root, env) => {
  const out = new Set()
  const targets = new Set()
  for (const e of readRecord(env).entries)
    if (e.scope === 'project' && path.resolve(e.root) === root) {
      out.add(e.skill)
      e.targets.forEach((t) => targets.add(t))
    }
  return { skills: out, targets: [...targets] }
}

export function listProjectSkills({ repo = REPO, project, env = process.env } = {}) {
  const root = projectRoot(project, env)
  const settings = readSettings(root)
  const { tags } = projectTags(root, readProfile(root))
  const here = installedHere(root, env)
  const rows = loadSkills(repo).map((s) => ({
    name: s.name,
    stacks: s.stacks,
    fits: fits(s, tags),
    installed: here.skills.has(s.name),
    state: settings.disabled.includes(s.name)
      ? 'disabled'
      : settings.enabled.includes(s.name)
        ? 'enabled'
        : fits(s, tags)
          ? 'fits'
          : 'left out'
  }))
  return { root, tags, rows }
}

export function formatProjectSkills(r, t = text('en')) {
  const state = (x) => t(`project.state.${x.state.replace(' ', '-')}`)
  const width = Math.max(...r.rows.map((x) => x.name.length))
  const mark = Math.max(9, t('project.installed').length)
  const states = Math.max(8, ...r.rows.map((x) => state(x).length))
  const out = [t('project.title', { root: r.root, tags: r.tags.join(', ') || t('project.none') })]
  for (const x of r.rows)
    out.push(
      `  ${x.name.padEnd(width)}  ${(x.installed ? t('project.installed') : '-').padEnd(mark)}  ${state(x).padEnd(states)}  ${x.stacks.join(', ') || t('project.general')}`
    )
  out.push(t('project.summary', { count: r.rows.filter((x) => x.installed).length }))
  return out.join('\n')
}

export function switchSkills(
  action,
  names,
  { repo = REPO, project, agents, dryRun = false, env = process.env, say = text('en') } = {}
) {
  if (!names?.length) throw new Error(`usage: agent-skills project ${action} <skill>[,<skill>...] [--dry-run]`)
  const root = projectRoot(project, env)
  selectSkills(repo, names)
  const settings = readSettings(root)
  const lines = []
  if (action === 'disable') {
    const { targets } = resolveTargetList('all', { uninstall: true })
    const r = uninstall({ targets, scope: 'project', project: root, skills: names, dryRun, env })
    lines.push(...r.lines)
    settings.disabled.push(...names)
    settings.enabled = settings.enabled.filter((n) => !names.includes(n))
  } else {
    settings.disabled = settings.disabled.filter((n) => !names.includes(n))
    const { tags } = projectTags(root, readProfile(root))
    const all = loadSkills(repo)
    for (const n of names)
      if (
        !fits(
          all.find((s) => s.name === n),
          tags
        )
      )
        settings.enabled.push(n)
    const here = installedHere(root, env)
    const { targets } =
      here.targets.length && !agents ? { targets: here.targets } : chooseTargets(agents, { root, env })
    const r = install({ repo, targets, scope: 'project', project: root, skills: names, dryRun, env })
    lines.push(...r.lines, ...r.warnings.map((w) => `note: ${w}`))
  }
  const saved = writeSettings(root, settings, { dryRun })
  if (saved.changed) lines.push(say(dryRun ? 'project.wouldUpdate' : 'project.updated'))
  lines.push(say(`project.${action}d${dryRun ? 'Dry' : ''}`, { names: names.join(', '), root }))
  return {
    action,
    skills: names,
    root,
    dryRun,
    enabled: settings.enabled,
    disabled: settings.disabled,
    settingsChanged: Boolean(saved.changed),
    lines
  }
}
