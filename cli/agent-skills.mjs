#!/usr/bin/env node
/*
 * agent-skills: install portable agent skills into Claude Code, Codex, Cursor, Antigravity CLI, Gemini CLI, OpenCode,
 * GitHub Copilot, Devin, Kiro, Junie, Augment, Cline, Continue, Trae and Zed (this repository's skills, or a scanned
 * third-party folder or repository); set a project up in one step (init), switch skills per project, update to the
 * newest release tag (update), write the plugin manifests (manifest), grade the trigger evals (eval), scan skills
 * (scan), check skills-lock.json (lock), report token costs; manage the commit-msg hook, Claude attribution and the
 * tracker client. `<command> --help` prints the help of that command and does nothing else. Errors print one line in the
 * chosen language; DEBUG=1 adds the stack trace. Zero runtime dependencies, Node >= 20.
 */

import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { describeTargets, TARGETS, usageHint } from './lib/adapters.mjs'
import { generate } from './lib/agent-files.mjs'
import { attributionStatus, setAttribution } from './lib/attribution.mjs'
import { doctor, formatDoctor } from './lib/doctor.mjs'
import {
  confirm,
  EVAL_AGENTS,
  estimate,
  formatStatic,
  runAgentEvals,
  skillNameProblem,
  staticEval
} from './lib/evals.mjs'
import { installHook, uninstallHook, hookStatus } from './lib/hooks.mjs'
import { installStatusLine, statusLine } from './lib/statusline.mjs'
import { permissionAgents, writePermissions } from './lib/permissions.mjs'
import { createServer, serve } from './lib/mcp-server.mjs'
import { smoke } from './lib/mcp-smoke.mjs'
import {
  guardAgents,
  guardStatus,
  installGuard,
  installPortableGuard,
  installTestGuard,
  portableGuardAgents,
  portableGuardStatus,
  testGuardAgents,
  testGuardStatus,
  uninstallGuard,
  uninstallPortableGuard,
  uninstallTestGuard
} from './lib/agent-guard.mjs'
import { installWorkRecord, uninstallWorkRecord, workRecordAgents, workRecordStatus } from './lib/work-record.mjs'
import { forgetGone, install, resolveTargetList, shadowProblems, sync, uninstall } from './lib/installer.mjs'
import { REPO } from './lib/paths.mjs'
import { formatFinding, scanSkills } from './lib/skill-scan.mjs'
import { LOCK_FILE, lockStatus } from './lib/skills-lock.mjs'
import { prepareSource } from './lib/sources.mjs'
import { checkRepo, loadSkill, loadSkills, readManifest, serializeManifest, syncTemplates } from './lib/skills.mjs'
import { budgetsOf, tokenRows } from './lib/skills.mjs'
import { formatTokens, tokensMarkdown, TOKENS_DOC } from './lib/tokens.mjs'
import { formatTechnologies, technologyMap } from './lib/technologies.mjs'
import { readRulesIndex } from './lib/rules.mjs'
import { errorText, fail, pickLanguage } from './lib/lang.mjs'
import { commandHelp, flagValue, helpText, parseArgs, wantsHelp } from './lib/usage.mjs'
import {
  detectErrorText,
  detectText,
  formatResult,
  pickDetectLanguage,
  updateProfile
} from '../shared/scripts/project.mjs'

const VERSION = JSON.parse(readFileSync(path.join(REPO, 'package.json'), 'utf8')).version

const listArg = (value) =>
  value
    ? String(value)
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
    : undefined

function scopeOf(opts) {
  if (opts.scope) return opts.scope
  return opts.project ? 'project' : 'user'
}

function modeOf(opts) {
  if (opts.link && opts.copy) throw fail('error.linkOrCopy')
  return opts.link ? 'link' : opts.copy ? 'copy' : opts.mode
}

const print = (...lines) => console.log(lines.join('\n'))

async function wordsFor(opts) {
  const { pickLanguage, text } = await import('./lib/lang.mjs')
  const lang = pickLanguage(opts.lang)
  return text(opts.json ? 'en' : lang)
}

async function main(argv) {
  const [command = 'help', ...rest] = argv
  if (command !== 'tasks' && (wantsHelp(rest) || (command === 'help' && rest[0] && !rest[0].startsWith('-')))) {
    const about = command === 'help' ? rest.find((a) => !a.startsWith('-')) : command
    const help = commandHelp(pickLanguage(flagValue(rest, 'lang')), about ?? command)
    if (!help) throw fail('error.command', { command: about })
    print(help)
    return 0
  }
  if (command === 'tasks') {
    if (wantsHelp(rest)) rest.unshift('help')
    if (rest[0] === 'validate') {
      const opts = parseArgs(rest.slice(1))
      const target = opts._[0] || process.cwd()
      const { validateTasksRoot } = await import('./lib/task-files.mjs')
      const report = validateTasksRoot(target)
      if (opts.json) {
        print(JSON.stringify(report, null, 2))
        return report.ok ? 0 : 1
      }
      const say = await wordsFor(opts)
      for (const warning of report.warnings) print(say('tasks.warning', { warning }))
      if (report.tasks.length === 0) {
        print(say('tasks.validateEmpty', { dir: target }))
        return 0
      }
      for (const task of report.tasks) {
        if (task.ok) {
          print(say('tasks.validateOk', { key: task.key }))
        } else {
          for (const err of task.errors) console.error(say('tasks.validateFail', { key: task.key, error: err }))
        }
      }
      return report.ok ? 0 : 1
    }
    const { main: tasks } = await import('../skills/task/scripts/tasks.mjs')
    return tasks(rest)
  }
  const opts = parseArgs(rest, { command: command === 'guard' })

  switch (command) {
    case 'list': {
      const manifest = readManifest(REPO)
      if (opts.json) {
        print(JSON.stringify(manifest, null, 2))
        return 0
      }
      const say = await wordsFor(opts)
      const width = Math.max(...manifest.skills.map((s) => s.name.length))
      for (const category of ['workflow', 'quality', 'docs', 'audit', 'meta']) {
        const skills = manifest.skills.filter((s) => s.category === category)
        if (!skills.length) continue
        print(`${category}`)
        for (const s of skills) print(`  ${s.name.padEnd(width)}  ${s.title}`)
      }
      print('', say('list.total', { count: manifest.skills.length }))
      return 0
    }

    case 'install': {
      const { pickLanguage, text } = await import('./lib/lang.mjs')
      const say = text(pickLanguage(opts.lang))
      const { targets, notices } = resolveTargetList(opts.target || opts.targets, {
        legacyWindsurf: Boolean(opts['legacy-windsurf'])
      })
      for (const n of notices) print(`note: ${n}`)
      const scope = scopeOf(opts)
      let source = null
      if (opts.pack && opts._[0]) throw fail('error.sourceOrPack')
      const from = opts.pack ? (await import('./lib/packs.mjs')).packSource(opts.pack) : opts._[0]
      if (from) {
        source = prepareSource(from)
        for (const n of source.notes) print(`note: ${n}`)
        for (const f of source.findings) print(formatFinding(f))
        const errors = source.findings.filter((f) => f.severity === 'error')
        if (errors.length && !opts['accept-risk']) {
          source.cleanup()
          print(say('install.refusedScan', { count: errors.length, from }))
          return 1
        }
        print(
          say('install.scan', {
            skills: source.skills.length,
            errors: errors.length,
            warnings: source.findings.length - errors.length,
            accepted: errors.length ? say('install.accepted') : ''
          })
        )
        const shadows = shadowProblems(source.skills, source.lock, { replace: Boolean(opts.replace) })
        if (shadows.length) {
          source.cleanup()
          for (const line of shadows) print(`x ${line}`)
          print(say('install.refusedShadow', { count: shadows.length, from }))
          return 1
        }
      }
      let result
      try {
        result = install({
          targets,
          scope,
          project: opts.project,
          skills: listArg(opts.skills),
          mode: source ? 'copy' : modeOf(opts),
          format: opts.format || 'skills',
          dryRun: Boolean(opts['dry-run']),
          force: Boolean(opts.force),
          merge: Boolean(opts.merge),
          keepMine: Boolean(opts.mine),
          say,
          ...(source
            ? {
                replace: Boolean(opts.replace),
                repo: source.dir,
                skillList: source.skills,
                lockSource: { ...source.lock, skillPath: (s) => `${s.relPath ? `${s.relPath}/` : ''}SKILL.md` }
              }
            : {})
        })
      } finally {
        source?.cleanup()
      }
      print(
        `${opts['dry-run'] ? say('cli.dry') : ''}${say('install.title', { targets: targets.join(', '), scope: `${scope}${scope === 'project' ? ` (${result.root})` : ''}`, mode: result.mode, format: opts.format || 'skills' })}`
      )
      print(...result.lines)
      for (const w of result.warnings) print(`${say('cli.note')}: ${w}`)
      print(
        say('install.summary', {
          count: result.changed,
          skipped: result.skipped ? say('install.skipped', { count: result.skipped }) : '',
          dry: opts['dry-run'] ? say('cli.nothingWritten') : ''
        })
      )
      if (scope === 'project' && !opts['no-detect']) {
        try {
          print(
            formatResult(
              updateProfile(result.root, { dryRun: Boolean(opts['dry-run']) }),
              result.root,
              pickDetectLanguage(opts.lang)
            )
          )
        } catch (error) {
          const lang = pickDetectLanguage(opts.lang)
          print(detectText(lang)('detect.note', { message: detectErrorText(error, lang) }))
        }
      }
      if (!opts['dry-run'] && result.changed)
        print(
          `${say('install.try')}: ${targets.map((t) => `${t}: ${usageHint(t, opts.format || 'skills', (listArg(opts.skills) || ['task'])[0], say)}`).join(' · ')}`
        )
      return result.skipped ? 1 : 0
    }

    case 'uninstall': {
      const { pickLanguage, text } = await import('./lib/lang.mjs')
      const say = text(pickLanguage(opts.lang))
      if (opts.gone) {
        if (opts.target || opts.targets || opts.skills || opts.project) throw fail('error.goneAlone')
        const { roots } = forgetGone({ dryRun: Boolean(opts['dry-run']) })
        const { display, homeDir } = await import('./lib/paths.mjs')
        print(`${opts['dry-run'] ? say('cli.dry') : ''}${say('uninstall.goneTitle')}`)
        if (!roots.length) print(say('uninstall.goneNone'))
        for (const r of roots)
          print(
            `- ${say('uninstall.goneProject', { root: display(r.root, { home: homeDir(process.env) }), count: r.count })}`
          )
        print(say('uninstall.goneSummary', { count: roots.length }))
        return 0
      }
      const { targets } = resolveTargetList(opts.target || opts.targets, { uninstall: true })
      const scope = scopeOf(opts)
      const result = uninstall({
        targets,
        scope,
        project: opts.project,
        skills: listArg(opts.skills),
        dryRun: Boolean(opts['dry-run']),
        force: Boolean(opts.force),
        say
      })
      print(`${opts['dry-run'] ? say('cli.dry') : ''}${say('uninstall.title', { targets: targets.join(', '), scope })}`)
      print(...(result.lines.length ? result.lines : [say('uninstall.nothing')]))
      print(say('uninstall.summary', { count: result.removed }))
      return 0
    }

    case 'sync': {
      const { pickLanguage, text } = await import('./lib/lang.mjs')
      const say = text(pickLanguage(opts.lang))
      const results = sync({
        skills: listArg(opts.skills),
        dryRun: Boolean(opts['dry-run']),
        merge: Boolean(opts.merge),
        keepMine: Boolean(opts.mine),
        say
      })
      if (!results.length) print(say('sync.nothing'))
      for (const r of results) print(`${r.root}:`, ...r.lines.map((l) => `  ${l}`))
      return results.some((r) => r.conflicts) ? 1 : 0
    }

    case 'diff': {
      const { formatOwnChanges, ownChanges } = await import('./lib/own-changes.mjs')
      const say = await wordsFor(opts)
      const report = ownChanges({ skill: opts._[0], project: opts.project })
      print(opts.json ? JSON.stringify(report, null, 2) : formatOwnChanges(report, say))
      return 0
    }

    case 'update': {
      const { update } = await import('./lib/update.mjs')
      const { pickLanguage } = await import('./lib/lang.mjs')
      const r = update({
        channel: opts.channel,
        remote: opts.remote,
        dryRun: Boolean(opts['dry-run']),
        merge: Boolean(opts.merge),
        lang: pickLanguage(opts.lang)
      })
      print(...r.lines)
      return r.code
    }

    case 'vendors': {
      const { projectRoot } = await import('./lib/init.mjs')
      const { formatVendorList, vendorSkills } = await import('./lib/vendor-skills.mjs')
      const root = projectRoot(opts.project)
      const list = vendorSkills(root)
      print(opts.json ? JSON.stringify(list, null, 2) : formatVendorList(list, root, await wordsFor(opts)))
      return 0
    }

    case 'rules': {
      const { checkProject, formatFindings, readRulesIndex, selectRules } = await import('./lib/rules.mjs')
      if (opts.write) {
        const { projectRoot } = await import('./lib/init.mjs')
        const { formatRuleFiles, ruleFiles, writeRuleFiles } = await import('./lib/rule-files.mjs')
        const agents = listArg(opts.agents) || []
        if (!agents.length) throw fail('error.rulesAgents')
        const files = ruleFiles(REPO, { agents, tech: listArg(opts.tech) || [] })
        const dryRun = Boolean(opts['dry-run'])
        const result = writeRuleFiles(projectRoot(opts.project), files, { dryRun, force: Boolean(opts.force) })
        print(
          opts.json
            ? JSON.stringify(
                result.map(({ text, ...r }) => r),
                null,
                2
              )
            : formatRuleFiles(result, { dryRun }, await wordsFor(opts))
        )
        return 0
      }
      if (opts.check) {
        const { projectRoot } = await import('./lib/init.mjs')
        const result = checkProject(readRulesIndex(REPO), projectRoot(opts.project), {
          tech: listArg(opts.tech) || [],
          files: listArg(opts.files) || [],
          severity: opts.severity || null
        })
        print(opts.json ? JSON.stringify(result, null, 2) : formatFindings(result, await wordsFor(opts)))
        return result.findings.length ? 1 : 0
      }
      const picked = selectRules(readRulesIndex(REPO), {
        tech: listArg(opts.tech) || [],
        files: listArg(opts.files) || [],
        severity: opts.severity || null
      })
      if (opts.json) print(JSON.stringify(picked, null, 2))
      else if (!picked.length) print((await wordsFor(opts))('rules.none'))
      else for (const r of picked) print(`${r.id} (${r.severity}): ${r.title} ${r.url}`)
      return 0
    }

    case 'init': {
      const { formatInit, init } = await import('./lib/init.mjs')
      const result = init({
        project: opts.project,
        agents: opts.agents,
        dryRun: Boolean(opts['dry-run']),
        docsIndex: !opts['no-docs-index'],
        mcp: Boolean(opts.mcp)
      })
      if (opts.json) {
        const { install: installed, profile, ...rest } = result
        print(
          JSON.stringify(
            { ...rest, profile: profile.profile, installLines: installed.lines, warnings: installed.warnings },
            null,
            2
          )
        )
      } else {
        print(formatInit(result, await wordsFor(opts), pickDetectLanguage(opts.lang)))
      }
      return result.skipped ? 1 : 0
    }

    case 'tokens': {
      let budgets = {}
      try {
        budgets = budgetsOf(readManifest(REPO))
      } catch {}
      const rows = tokenRows(loadSkills(REPO), { budgets })
      print(
        opts.json
          ? JSON.stringify(rows, null, 2)
          : opts.markdown
            ? tokensMarkdown(rows).trimEnd()
            : formatTokens(rows, await wordsFor(opts))
      )
      return 0
    }

    case 'project': {
      const sub = opts._[0]
      const { formatProjectSkills, listProjectSkills, switchSkills } = ['list', 'enable', 'disable'].includes(sub)
        ? await import('./lib/project-skills.mjs')
        : {}
      if (sub === 'list') {
        const r = listProjectSkills({ project: opts.project })
        print(opts.json ? JSON.stringify(r, null, 2) : formatProjectSkills(r, await wordsFor(opts)))
        return 0
      }
      if (sub === 'enable' || sub === 'disable') {
        const names = opts._.slice(1).flatMap((n) => listArg(n))
        const r = switchSkills(sub, names, {
          project: opts.project,
          agents: opts.agents,
          dryRun: Boolean(opts['dry-run']),
          say: await wordsFor(opts)
        })
        print(...(opts.json ? [JSON.stringify(r, null, 2)] : r.lines))
        return 0
      }
      if (sub === 'export' || sub === 'import') {
        const { projectRoot } = await import('./lib/init.mjs')
        const bundle = await import('./lib/project-bundle.mjs')
        const root = projectRoot(opts.project)
        if (sub === 'export') {
          const text = `${JSON.stringify(bundle.exportProject(root), null, 2)}\n`
          if (typeof opts.out !== 'string') {
            process.stdout.write(text)
            return 0
          }
          writeFileSync(path.resolve(opts.out), text)
          print((await wordsFor(opts))('bundle.wrote', { file: opts.out }))
          return 0
        }
        const say = await wordsFor(opts)
        const file = opts._[1]
        if (!file) throw new Error(say('bundle.usage'))
        let data
        try {
          data = JSON.parse(readFileSync(path.resolve(file), 'utf8'))
        } catch (error) {
          throw new Error(say('bundle.notJson', { file, error: error.message }))
        }
        const dryRun = Boolean(opts['dry-run'])
        const results = bundle.importProject(root, data, { force: Boolean(opts.force), dryRun })
        print(opts.json ? JSON.stringify(results, null, 2) : bundle.formatImport(results, { dryRun, say }))
        return 0
      }
      if (sub) throw new Error((await wordsFor(opts))('bundle.unknown', { sub }))
      const root = path.resolve(opts.project || process.cwd())
      const lang = pickDetectLanguage(opts.lang)
      let result
      try {
        result = updateProfile(root, { dryRun: Boolean(opts['dry-run']) })
      } catch (error) {
        throw new Error(detectErrorText(error, lang), { cause: error })
      }
      print(opts.json ? JSON.stringify(result, null, 2) : formatResult(result, root, lang))
      return 0
    }

    case 'packs': {
      const { PACKS, formatPacks } = await import('./lib/packs.mjs')
      print(opts.json ? JSON.stringify(PACKS, null, 2) : formatPacks(await wordsFor(opts)))
      return 0
    }

    case 'scan': {
      const say = await wordsFor(opts)
      const dirs = opts._.length ? opts._ : []
      if (!dirs.length) throw new Error(say('scan.needsFolder'))
      const { discoverSkills } = await import('./lib/sources.mjs')
      const found = dirs.flatMap((d) => {
        const skills = discoverSkills(path.resolve(d))
        if (!skills.length) throw new Error(say('scan.noSkill', { dir: d }))
        return skills
      })
      const findings = scanSkills(found)
      if (opts.json) print(JSON.stringify({ skills: found.length, findings }, null, 2))
      else {
        for (const f of findings) print(formatFinding(f))
        const errors = findings.filter((f) => f.severity === 'error').length
        print(say('scan.total', { count: found.length, errors, warnings: findings.length - errors }))
      }
      return findings.some((f) => f.severity === 'error') ? 1 : 0
    }

    case 'drift': {
      const { checkDrift, DEFAULT_FILES, formatDrift } = await import('./lib/drift.mjs')
      const { projectRoot } = await import('./lib/init.mjs')
      const result = checkDrift(projectRoot(opts.project), { files: listArg(opts.files) || DEFAULT_FILES })
      print(opts.json ? JSON.stringify(result, null, 2) : formatDrift(result, await wordsFor(opts)))
      return result.findings.length || result.missing.length ? 1 : 0
    }

    case 'lock': {
      const say = await wordsFor(opts)
      const root = path.resolve(opts.project || process.cwd())
      const status = lockStatus(root)
      if (opts.json) print(JSON.stringify(status, null, 2))
      else if (!status.exists) print(say('lock.none', { file: LOCK_FILE, root }))
      else if (status.error) print(say('lock.error', { error: status.error }))
      else {
        for (const e of status.entries)
          print(
            `${e.state === 'tracked' ? '=' : 'x'} ${e.name} ${say(`lock.${e.state}`)}${e.state === 'modified' ? ` (${e.modified.join(', ')})` : ''}`
          )
        print(say('lock.total', { count: status.entries.length, file: LOCK_FILE }))
      }
      const bad = status.error || status.entries.some((e) => e.state !== 'tracked')
      return opts.check && bad ? 1 : 0
    }

    case 'audit': {
      const say = await wordsFor(opts)
      const { audit, auditAgainst, formatAudit, formatAuditAgainst } = await import('./lib/provenance.mjs')
      if (opts._[0]) {
        const against = auditAgainst(opts._[0], { project: opts.project })
        print(opts.json ? JSON.stringify(against, null, 2) : formatAuditAgainst(against, say))
        return against.problems ? 1 : 0
      }
      const report = audit()
      print(opts.json ? JSON.stringify(report, null, 2) : formatAudit(report, say))
      return report.problems ? 1 : 0
    }

    case 'doctor': {
      const say = await wordsFor(opts)
      const report = doctor({ project: opts.project, say })
      print(opts.json ? JSON.stringify(report, null, 2) : formatDoctor(report, say))
      return report.problems.length ? 1 : 0
    }

    case 'agent-files': {
      const say = await wordsFor(opts)
      const result = generate({
        say,
        project: opts.project,
        skills: opts.skills,
        agents: opts.agents,
        check: Boolean(opts.check),
        force: Boolean(opts.force),
        prune: Boolean(opts.prune),
        dryRun: Boolean(opts['dry-run'])
      })
      if (opts.json) {
        const { items, ...rest } = result
        print(
          JSON.stringify(
            { ...rest, items: items.map(({ rel, kind, agents, state }) => ({ path: rel, kind, agents, state })) },
            null,
            2
          )
        )
      } else {
        const prefix = opts.check ? say('gen.headCheck') : opts['dry-run'] ? say('gen.headDry') : ''
        print(say('gen.head', { prefix, root: result.root.split(path.sep).join('/') }), ...result.lines)
        if (opts.check)
          print(
            result.failed
              ? say('gen.checkFailed', { count: result.failed })
              : result.refused
                ? say('gen.checkRefused')
                : say('gen.checkOk')
          )
        else
          print(
            say('gen.changes', {
              count: result.changed,
              kept: result.kept ? say('gen.changesKept', { count: result.kept }) : '',
              refused: result.refused ? say('gen.changesRefused', { count: result.refused }) : '',
              dry: opts['dry-run'] ? say('gen.nothingWritten') : ''
            })
          )
        if (result.refused) print(say('gen.refusedNote', { count: result.refused }))
      }
      return result.failed || result.kept || result.refused ? 1 : 0
    }

    case 'hooks': {
      const say = await wordsFor(opts)
      const action = opts._[0] || 'status'
      const project = path.resolve(opts.project || process.cwd())
      if (opts['agent-guard']) {
        const dryRun = Boolean(opts['dry-run'])
        if (action === 'install')
          print(...installGuard(project, { agents: guardAgents(opts.agents), dryRun, say }).lines)
        else if (action === 'uninstall')
          print(
            ...uninstallGuard(project, { agents: opts.agents ? guardAgents(opts.agents) : undefined, dryRun, say })
              .lines
          )
        else if (action === 'status') print(guardStatus(project, say).line)
        else throw new Error(say('hooks.usageGuard'))
        return 0
      }
      if (opts['test-guard']) {
        const dryRun = Boolean(opts['dry-run'])
        if (action === 'install')
          print(...installTestGuard(project, { agents: testGuardAgents(opts.agents), dryRun, say }).lines)
        else if (action === 'uninstall')
          print(
            ...uninstallTestGuard(project, {
              agents: opts.agents ? testGuardAgents(opts.agents) : undefined,
              dryRun,
              say
            }).lines
          )
        else if (action === 'status') print(testGuardStatus(project, say).line)
        else throw new Error(say('hooks.usageTestGuard'))
        return 0
      }
      if (opts['portable-guard']) {
        const dryRun = Boolean(opts['dry-run'])
        if (action === 'install')
          print(...installPortableGuard(project, { agents: portableGuardAgents(opts.agents), dryRun, say }).lines)
        else if (action === 'uninstall')
          print(
            ...uninstallPortableGuard(project, {
              agents: opts.agents ? portableGuardAgents(opts.agents) : undefined,
              dryRun,
              say
            }).lines
          )
        else if (action === 'status') print(portableGuardStatus(project, say).line)
        else throw new Error(say('hooks.usagePortableGuard'))
        return 0
      }
      if (opts['work-record']) {
        const agents = opts.agents ? workRecordAgents(opts.agents) : undefined
        const choices = { agents, dryRun: Boolean(opts['dry-run']), say }
        if (action === 'install') print(...installWorkRecord(project, { ...choices, paid: opts.paid }).lines)
        else if (action === 'uninstall') print(...uninstallWorkRecord(project, choices).lines)
        else if (action === 'status') print(...workRecordStatus(project, { say }).lines)
        else throw new Error(say('hooks.usageWorkRecord'))
        return 0
      }
      const dryRun = Boolean(opts['dry-run'])
      const dry = dryRun ? [say('hooks.dryRun')] : []
      if (action === 'install')
        print(...installHook(project, { force: Boolean(opts.force), dryRun, say }).lines, ...dry)
      else if (action === 'uninstall') print(...uninstallHook(project, { dryRun, say }).lines, ...dry)
      else if (action === 'status') {
        const s = hookStatus(project)
        print(
          s.error
            ? s.error
            : `${say(s.installed ? 'hooks.statusOn' : 'hooks.statusOff', { dir: s.dir })}${s.hooksPath ? ` (core.hooksPath = ${s.hooksPath})` : ''}`
        )
        print(guardStatus(project, say).line)
        print(testGuardStatus(project, say).line)
        print(portableGuardStatus(project, say).line)
        print(...workRecordStatus(project, { say }).lines)
      } else throw new Error(say('hooks.usage'))
      return 0
    }

    case 'statusline': {
      if (opts._[0] === 'install') {
        print(
          installStatusLine({ force: Boolean(opts.force), dryRun: Boolean(opts['dry-run']), say: await wordsFor(opts) })
            .line
        )
        return 0
      }
      let input = {}
      if (!process.stdin.isTTY && !opts['no-stdin']) {
        try {
          input = JSON.parse(readFileSync(0, 'utf8') || '{}')
        } catch {
          input = {}
        }
      }
      print(
        statusLine({ input, agent: opts.agent, model: opts.model, cwd: path.resolve(opts.project || process.cwd()) })
      )
      return 0
    }

    case 'permissions': {
      const say = await wordsFor(opts)
      const project = path.resolve(opts.project || process.cwd())
      const r = writePermissions(project, {
        agents: permissionAgents(opts.agents, say),
        dryRun: Boolean(opts['dry-run']),
        say
      })
      if (opts.json) print(JSON.stringify({ results: r.results, skipped: r.skipped }, null, 2))
      else print(...r.lines)
      return 0
    }

    case 'mcp': {
      const say = await wordsFor(opts)
      const project = path.resolve(opts.project || process.cwd())
      if (!existsSync(project)) throw new Error(say('mcpServer.noProject', { dir: project }))
      if (process.stdin.isTTY) console.error(say('mcpServer.terminal'))
      await serve(createServer({ repo: REPO, project, version: VERSION }))
      return 0
    }

    case 'mcp-smoke': {
      const say = await wordsFor(opts)
      const timeout = opts.timeout === undefined ? 10 : Number(opts.timeout)
      if (!Number.isFinite(timeout) || timeout <= 0) throw new Error(say('mcp.badTimeout'))
      if (timeout > 2_147_483) throw new Error(say('mcp.timeoutTooLong'))
      const r = await smoke(path.resolve(opts.project || process.cwd()), {
        timeout,
        only: opts.server,
        dryRun: Boolean(opts['dry-run']),
        call: !opts['no-call'],
        version: VERSION,
        say
      })
      if (opts.json) print(JSON.stringify(r.rows, null, 2))
      else print(...r.lines)
      return r.failed ? 1 : 0
    }

    case 'guard': {
      const { check } = await import('../shared/scripts/delete-guard.mjs')
      const say = await wordsFor(opts)
      const command = opts._.join(' ')
      if (!command) throw new Error(say('guard.usage'))
      const reason = check(command, { cwd: path.resolve(opts.project || process.cwd()) })
      print(reason || say('guard.ok'))
      return reason ? 2 : 0
    }

    case 'config': {
      const say = await wordsFor(opts)
      const [key, value = 'status'] = opts._
      if (key !== 'attribution') throw new Error(say('config.usage'))
      if (value === 'status') {
        const s = attributionStatus({ project: opts.project })
        print(
          `${say(s.off ? 'config.statusOff' : 'config.statusOn', { file: s.file })}${s.legacyOff ? ' (includeCoAuthoredBy: false)' : ''}`
        )
        return 0
      }
      if (!['on', 'off'].includes(value)) throw new Error(say('config.usage'))
      const r = setAttribution(value, { project: opts.project, dryRun: Boolean(opts['dry-run']) })
      print(
        r.changed
          ? say(opts['dry-run'] ? 'config.wouldUpdate' : 'config.updated', { file: r.file, value })
          : say('config.already', { file: r.file, value })
      )
      if (value === 'off') print(say('config.otherAgents'))
      return 0
    }

    case 'manifest': {
      const say = await wordsFor(opts)
      const dryRun = Boolean(opts['dry-run'])
      if (dryRun && !opts.write) throw new Error(say('manifest.dryNeedsWrite'))
      if (opts.write && !dryRun) {
        const written = syncTemplates(REPO)
        for (const w of written) print(say('manifest.synced', { file: w }))
      }
      const { errors, manifest, tokensDoc, plugins } = checkRepo(REPO, { rebudget: listArg(opts.rebudget) || [] })
      if (opts.write && manifest) {
        const generated = ['skills.json', TOKENS_DOC, ...plugins.keys()]
        const outOfDate = (e) =>
          generated.some((f) => e.startsWith(`${f} is out of date`) || e.startsWith(`${f} is missing:`))
        if (dryRun) {
          for (const e of errors.filter(outOfDate))
            print(say('manifest.wouldUpdate', { file: e.split(/ is (?:out of date|missing:)/)[0] }))
          print(say('manifest.dryNothing'))
        } else {
          writeFileSync(path.join(REPO, 'skills.json'), serializeManifest(manifest))
          const withDoc = existsSync(path.join(REPO, '.docs'))
          if (withDoc) writeFileSync(path.join(REPO, TOKENS_DOC), tokensDoc)
          print(
            say(withDoc ? 'manifest.wroteWithDoc' : 'manifest.wrote', {
              count: manifest.skills.length,
              doc: TOKENS_DOC
            })
          )
          for (const [rel, content] of plugins) {
            const file = path.join(REPO, rel)
            if (existsSync(file) && readFileSync(file, 'utf8') === content) continue
            mkdirSync(path.dirname(file), { recursive: true })
            writeFileSync(file, content)
            print(say('manifest.wroteFile', { file: rel }))
          }
        }
        const copy = (e) => / differs from | is missing \(copy of /.test(e)
        if (dryRun) for (const e of errors.filter(copy)) print(say('manifest.wouldSync', { error: e }))
        const remaining = errors.filter((e) => !outOfDate(e) && !(dryRun && copy(e)))
        for (const e of remaining) print(say('manifest.error', { error: e }))
        return remaining.length ? 1 : 0
      }
      if (opts.check) {
        if (errors.length) {
          for (const e of errors) print(say('manifest.error', { error: e }))
          return 1
        }
        print(say('manifest.ok', { count: manifest.skills.length }))
        if (opts.list) print(...formatTechnologies(technologyMap(manifest, readRulesIndex(REPO)), say))
        return 0
      }
      if (opts.technologies && manifest) {
        const map = technologyMap(manifest, readRulesIndex(REPO))
        print(opts.json ? JSON.stringify(map, null, 2) : formatTechnologies(map, say).join('\n'))
        return 0
      }
      if (manifest) print(serializeManifest(manifest).trimEnd())
      return 0
    }

    case 'eval': {
      if (opts.static && (opts.agent || opts.live)) throw fail('error.evalStatic')
      if (opts.live && !opts.agent) throw fail('error.evalLive', { list: Object.keys(EVAL_AGENTS).join('|') })
      const own = loadSkills(REPO)
      if (opts._[0] === 'results') {
        const report = await import('./lib/evals-report.mjs')
        const say = await wordsFor(opts)
        const dir = String(opts.out || report.RESULTS_DIR)
        const rows = report.newestPerSkill(report.readResults(path.resolve(dir), say))
        const names = own.map((s) => s.name)
        if (opts.json) print(JSON.stringify(rows, null, 2))
        else if (opts.markdown && rows.length) print(report.resultsMarkdown(rows, { names }).trimEnd())
        else print(report.formatResults(rows, { dir, names }, say))
        return rows.length ? 0 : 1
      }
      let skills = own
      let only = listArg(opts.skill) || []
      if (opts['skills-dir']) {
        const dir = path.resolve(String(opts['skills-dir']))
        if (!existsSync(dir)) throw fail('error.evalDir', { path: dir })
        const outside = readdirSync(dir, { withFileTypes: true })
          .filter((e) => e.isDirectory() && existsSync(path.join(dir, e.name, 'SKILL.md')))
          .map((e) => loadSkill(path.join(dir, e.name)))
        if (!outside.length) throw fail('error.evalDirEmpty', { path: dir })
        for (const skill of outside) {
          const problem = skillNameProblem(skill)
          if (problem) throw new Error(`--skills-dir: ${problem}`)
        }
        const names = new Set(outside.map((s) => s.name))
        skills = [...own.filter((s) => !names.has(s.name)), ...outside]
        if (!only.length) only = [...names]
      }
      const trust = { trustedRoot: path.join(REPO, 'skills'), allowChecks: Boolean(opts['allow-checks']) }
      if (!opts.agent) {
        const results = staticEval(skills, { only, ...trust })
        if (opts.json) print(JSON.stringify(results, null, 2))
        else print(formatStatic(results, { verbose: Boolean(opts.verbose) }, await wordsFor(opts)))
        return results.every((r) => r.ok) ? 0 : 1
      }
      if (!EVAL_AGENTS[opts.agent])
        throw fail('error.evalAgent', { name: opts.agent, list: Object.keys(EVAL_AGENTS).join(', ') })
      const runs = opts.runs === undefined ? 1 : Number(opts.runs)
      if (!Number.isInteger(runs) || runs < 1 || runs > 10) throw fail('error.evalRuns')
      const unknown = only.filter((n) => !skills.some((s) => s.name === n))
      if (unknown.length) throw fail('error.skillUnknown', { names: unknown.join(', ') })
      const { agentShell, livePlan, summarize, writeResults } = await import('./lib/evals-live.mjs')
      const marker = agentShell()
      if (marker)
        throw new Error(
          `the live eval costs money and is started by a person in their own terminal, not inside an agent's shell (${marker} is set); nothing ran`
        )
      const items = livePlan(skills, { only, runs })
      const cost = estimate(items, opts.agent)
      print(
        `agent eval with ${opts.agent}: ${cost.runs} runs, about ${cost.input} input and ${cost.output} output tokens`,
        `estimated cost: about $${cost.usd.toFixed(2)} (assumed $${cost.price.input} and $${cost.price.output} per million input and output tokens; your plan or credit may differ)`
      )
      if (!(await confirm('Run it and be billed for it? Type yes to go on [y/N]: '))) {
        print('', 'Cancelled: nothing ran, nothing was billed.')
        return 1
      }
      const { root, results } = runAgentEvals(items, opts.agent, {
        log: (line) => print(line),
        keep: Boolean(opts.keep),
        ...trust
      })
      const summary = { ...summarize(results, { agent: opts.agent, runs }), version: VERSION }
      const file = writeResults(path.resolve(String(opts.out || path.join('evals', 'results'))), summary)
      if (opts.json) print(JSON.stringify({ root, file, summary, results }, null, 2))
      for (const r of results.filter((x) => !x.ok && !x.baseline))
        print(
          `fail ${r.skill} ${r.kind === 'trigger' ? (r.expected ? 'must trigger' : 'must not trigger') : `case ${r.case}`}: ${r.prompt}`
        )
      const manual = results.filter((r) => r.manual && !r.baseline).length
      const signed = (n, unit = '') => (n === null ? 'n/a' : `${n > 0 ? '+' : ''}${n}${unit}`)
      print(
        `agent eval: ${summary.passed}/${summary.total} passed${manual ? `, ${manual} cases without checks to grade by hand` : ''}; ${root ? `workspaces in ${root}` : 'workspaces removed (--keep keeps them)'}`,
        `with the skill against without it, per case run: tokens ${signed(summary.tokenDelta)}, cost ${signed(summary.costDelta, ' USD')}`,
        `results: ${file}`
      )
      return results.every((r) => r.ok || r.baseline) ? 0 : 1
    }

    case 'targets': {
      const scope = scopeOf(opts)
      const lines = describeTargets(scope, await wordsFor(opts))
      for (const t of [...TARGETS, 'windsurf', 'amazonq', 'roo', 'aider']) print(`${t.padEnd(12)} ${lines[t]}`)
      return 0
    }

    case 'version':
    case '--version':
    case '-v':
      print(VERSION)
      return 0

    case 'help':
    case '--help':
    case '-h':
      print(helpText(pickLanguage(opts.lang), VERSION))
      return 0

    default:
      throw fail('error.command', { command })
  }
}

function errorLanguage(argv) {
  if (argv.includes('--json')) return 'en'
  try {
    return pickLanguage(flagValue(argv, 'lang'))
  } catch {
    return 'en'
  }
}

try {
  process.exitCode = await main(process.argv.slice(2))
} catch (error) {
  const oneLine = errorText(error, errorLanguage(process.argv.slice(2)))
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .join('; ')
  console.error(process.env.DEBUG === '1' ? error?.stack || oneLine : `agent-skills: ${oneLine}`)
  process.exitCode = 1
}
