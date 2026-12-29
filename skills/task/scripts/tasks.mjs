#!/usr/bin/env node
/*
 * Tracker client for the task skill. Fetches by script so the model spends no tokens on HTTP or re-reading.
 * Read-only unless `comment-draft --post --yes` is given explicitly; --dry-run makes fetch, attachments, notes --init and
 * the comment-draft skeleton say what they would write instead of writing it. A `Base branch` in workflow.md becomes a git
 * argument only when it passes branchProblem. A task goes to `.skribly/tasks/<safeKey>/` in the v1 task file format; one
 * that has a `.tasks/<id>/` folder from an older version stays there (task-paths.mjs). The full key names a new folder, so
 * `#7` of this repository is `owner-repo-7`, and the short number still finds it. `new` starts a task that has no issue.
 * `event` builds the skills.task.completed event of
 * @skribly/core as a CloudEvents 1.0 envelope: the outcome defaults from the STATE status (done or review is a
 * success, blocked a failure), and a host such as Skribly Agent sends it on. The lines for people speak the language of
 * `--lang pl` or AGENT_SKILLS_LANG=pl (scripts/lang/<lang>.json, copies of the CLI's cli/lang/<lang>/tasks.json kept
 * equal by `manifest --check`); file contents, JSON and the tracker's own errors stay as they are.
 */

import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync, realpathSync, renameSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadCredentials, permissionWarning } from './lib/credentials.mjs';
import { detect, detectFacts } from './lib/detect.mjs';
import { revArgs } from './launch.mjs';
import { canonical, currentBranch, git, originRemote, repoRoot } from './lib/git.mjs';
import { stripComments } from './lib/text.mjs';
import { request, TrackerError } from './lib/http.mjs';
import { canonicalTracker, dirName, RefError, resolveRef, TRACKERS } from './lib/ref.mjs';
import { diffTask, ensureExcluded, keptSections, localTasks, META_FILE, metaFor, readJson, readState, renderComments, renderTask, SHARED_META_FILE, sharedMeta, writeFileAtomic } from './lib/store.mjs';
import { pickLanguage, text } from './lib/lang.mjs';
import { formatDate, humanSize, isImage, shortHash } from './lib/text.mjs';
import { branchProblem } from './stack.mjs';
import { LEGACY_TASKS_DIR, safeKey, taskFolder, TASKS_DIR, workflowFile } from './task-paths.mjs';
import github from './trackers/github.mjs';
import gitlab from './trackers/gitlab.mjs';
import jira from './trackers/jira.mjs';
import linear from './trackers/linear.mjs';
import redmine from './trackers/redmine.mjs';
import skribly from './trackers/skribly.mjs';

export const REGISTRY = { redmine, jira, github, gitlab, linear, skribly };

function parseArgs(argv) {
  const flags = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--tracker' || a === '-t') flags.tracker = argv[++i];
    else if (a === '--lang') flags.lang = argv[++i];
    else if (a.startsWith('--lang=')) flags.lang = a.slice('--lang='.length);
    else if (a.startsWith('--tracker=')) flags.tracker = a.slice('--tracker='.length);
    else if (a.startsWith('--')) flags[a.slice(2)] = true;
    else flags._.push(a);
  }
  if (flags.tracker) flags.tracker = canonicalTracker(flags.tracker);
  return flags;
}

function workflowValue(root, key) {
  const file = workflowFile(root);
  if (!file) return '';
  const match = readFileSync(file, 'utf8').match(new RegExp(`^-\\s*${key}:\\s*([^\\s<]+)`, 'mi'));
  return match ? match[1].toLowerCase() : '';
}

const table = (rows, headers) => {
  const widths = headers.map((h, i) => Math.min(60, Math.max(h.length, ...rows.map((r) => String(r[i] ?? '').length))));
  const cell = (v, w) => {
    const s = String(v ?? '');
    return s.length > w ? `${s.slice(0, w - 1)}…` : s.padEnd(w);
  };
  return [headers, ...rows].map((r) => r.map((v, i) => cell(v, widths[i])).join('  ').trimEnd()).join('\n');
};

export async function run(argv, { cwd = process.cwd(), env = process.env, fetchImpl = globalThis.fetch, print = console.log } = {}) {
  const [first = 'help', ...rest] = argv;
  const command = rest.some((a) => a === '--help' || a === '-h') ? 'help' : first;
  const flags = parseArgs(rest);
  const say = text(pickLanguage(flags.lang, env));
  const here = canonical(cwd);
  const root = repoRoot(cwd) || here;
  const creds = loadCredentials(env);
  const origin = originRemote(root);
  const configured = (name) => REGISTRY[name]?.configured(creds) ?? false;
  const httpFor = (tracker) => (url, opts = {}) => request(url, {
    ...opts,
    label: tracker.label,
    fetchImpl,
    hint: say('tasks.hint', { env: tracker.env, file: creds.__file })
  });
  const rel = (p) => path.relative(here, p).split(path.sep).join('/') || '.';

  const typedId = (input) => String(input).replace(/^#/, '').replace(/[^\w.-]+/g, '-');

  const folderFor = (ref) => taskFolder(root, dirName(ref, origin), ref.key);

  const stored = (input) => {
    const id = typedId(input);
    const short = /^\d+$/.test(id) && origin?.path ? [taskFolder(root, id, `${origin.path}#${id}`)] : [];
    for (const folder of [taskFolder(root, id), ...short]) {
      const ref = folder.exists ? readJson(path.join(folder.dir, META_FILE))?.ref : null;
      if (ref) return { ref, ...folder };
    }
    return null;
  };

  const locate = (input) => {
    const known = flags.tracker ? null : stored(input);
    if (known) return known;
    const found = resolveRef(input, { tracker: flags.tracker, workflowTracker: workflowValue(root, 'Tracker'), creds, origin, configured });
    const here = found.project && origin?.path && origin.path.toLowerCase() === found.project.toLowerCase();
    const ref = here ? { ...found, project: origin.path, key: `${origin.path}#${found.number}` } : found;
    return { ref, ...folderFor(ref) };
  };

  const locateLocal = (input) => {
    const known = stored(input);
    if (known) return known;
    const typed = taskFolder(root, typedId(input));
    if (typed.exists) return typed;
    try {
      return locate(input);
    } catch (error) {
      if (!(error instanceof RefError)) throw error;
      return typed;
    }
  };

  const adoptNotes = (ids, dir) => {
    for (const id of ids) {
      const { dir: early, exists, rel: name } = taskFolder(root, id);
      if (!exists || !name.startsWith(`${TASKS_DIR}/`) || ['TASK.md', META_FILE, SHARED_META_FILE].some((n) => existsSync(path.join(early, n)))) continue;
      renameSync(early, dir);
      return;
    }
  };

  const keepOutOfGit = (folder) => {
    if (repoRoot(cwd) && ensureExcluded(root, folder.legacy ? LEGACY_TASKS_DIR : TASKS_DIR)) print(say('tasks.excluded', { dir: folder.legacy ? LEGACY_TASKS_DIR : TASKS_DIR }));
  };

  const requireTracker = (name, { anonymous = false } = {}) => {
    const tracker = REGISTRY[canonicalTracker(name)];
    if (!tracker) throw new RefError(say('tasks.unknownTracker', { name }));
    if (anonymous && tracker.anonymousFetch) return tracker;
    if (!tracker.configured(creds)) throw new RefError(say('tasks.notConfigured', { label: tracker.label, env: tracker.env, file: creds.__file }));
    return tracker;
  };

  switch (command) {
    case 'fetch': {
      const input = flags._[0];
      if (!input) throw new RefError(say('tasks.usageFetch'));
      const at = locate(input);
      const { ref } = at;
      const tracker = requireTracker(ref.tracker, { anonymous: true });
      const task = await tracker.fetchTask(ref, creds, httpFor(tracker));
      const folder = at.exists ? at : taskFolder(root, dirName(ref, origin), task.key);
      const { dir } = folder;
      const metaPath = path.join(dir, META_FILE);
      const previous = readJson(metaPath);
      const change = diffTask(previous, task);
      const now = new Date();
      if (flags['dry-run']) {
        print(say(change.first ? 'tasks.fetchDry' : 'tasks.fetchDryUpdate', { file: rel(path.join(dir, 'TASK.md')), key: task.key, title: task.title, status: task.status, comments: task.comments.length, attachments: task.attachments.length }));
        return 0;
      }
      if (!folder.exists) adoptNotes([typedId(input), dirName(ref, origin)], dir);
      const taskFile = path.join(dir, 'TASK.md');
      const kept = !folder.legacy && existsSync(taskFile) ? keptSections(readFileSync(taskFile, 'utf8')) : '';
      writeFileAtomic(taskFile, renderTask(task, now, { kept }));
      if (!folder.legacy) {
        const shared = path.join(dir, SHARED_META_FILE);
        writeFileAtomic(shared, `${JSON.stringify(sharedMeta(task, readJson(shared)), null, 2)}\n`);
      }
      writeFileAtomic(metaPath, `${JSON.stringify({ ...metaFor(task, ref, now), posted: previous?.posted || [] }, null, 2)}\n`);
      if (change.first) {
        const notesFile = path.join(dir, 'NOTES.md');
        if (existsSync(notesFile)) print(say('tasks.readNotes', { file: rel(notesFile) }));
        print(say('tasks.saved', { file: rel(path.join(dir, 'TASK.md')), key: task.key, title: task.title, status: task.status, comments: task.comments.length, attachments: task.attachments.length }));
        keepOutOfGit(folder);
        return 0;
      }
      const notes = [];
      if (change.statusChange) notes.push(say('tasks.statusChange', { from: change.statusChange.from, to: change.statusChange.to }));
      if (change.titleChange) notes.push(say('tasks.titleChange', { title: change.titleChange.to }));
      if (change.descriptionChanged) notes.push(say('tasks.descriptionChange', { file: rel(path.join(dir, 'TASK.md')) }));
      if (change.newAttachments.length) notes.push(say('tasks.newAttachments', { list: change.newAttachments.map((a) => a.name).join(', ') }));
      if (!notes.length && !change.newComments.length) {
        print(say('tasks.noChanges', { date: formatDate(previous.fetchedAt), file: rel(path.join(dir, 'TASK.md')) }));
        return 0;
      }
      print(say('tasks.changed', { key: task.key, date: formatDate(previous.fetchedAt) }));
      for (const note of notes) print(`- ${note}`);
      if (change.newComments.length) {
        print(`- ${say('tasks.newComments', { count: change.newComments.length })}\n`);
        print(renderComments(change.newComments));
      }
      return 0;
    }

    case 'notes': {
      const id = String(flags._[0] ?? '').replace(/^#/, '');
      if (!id || !/^[\w.-]+$/.test(id) || /^\.+$/.test(id)) throw new RefError(say('tasks.usageNotes'));
      const folder = locateLocal(id);
      const file = path.join(folder.dir, 'NOTES.md');
      if (existsSync(file)) {
        print(readFileSync(file, 'utf8').trimEnd());
        return 0;
      }
      if (!flags.init) {
        print(say('tasks.noNotes', { file: rel(file), id }));
        return 0;
      }
      if (flags['dry-run']) {
        print(say('tasks.notesDry', { file: rel(file) }));
        return 0;
      }
      const template = readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'templates', 'NOTES.md'), 'utf8');
      writeFileAtomic(file, template.split('<id>').join(id));
      print(say('tasks.notesWritten', { file: rel(file) }));
      keepOutOfGit(folder);
      return 0;
    }

    case 'new': {
      const [id, ...words] = flags._;
      const title = words.join(' ').trim();
      if (!id || !title || safeKey(id) !== id) throw new RefError(say('tasks.usageNew'));
      const folder = taskFolder(root, id);
      const file = path.join(folder.dir, 'TASK.md');
      if (existsSync(file)) throw new RefError(say('tasks.taskExists', { file: rel(file) }));
      if (flags['dry-run']) {
        print(say('tasks.newDry', { file: rel(file) }));
        return 0;
      }
      const task = { tracker: 'local', key: id, title, url: '' };
      writeFileAtomic(file, renderTask(task));
      if (!folder.legacy) writeFileAtomic(path.join(folder.dir, SHARED_META_FILE), `${JSON.stringify(sharedMeta(task), null, 2)}\n`);
      print(say('tasks.created', { file: rel(file) }));
      keepOutOfGit(folder);
      return 0;
    }

    case 'attachments': {
      const input = flags._[0];
      if (!input) throw new RefError(say('tasks.usageAttachments'));
      const { dir, legacy } = locate(input);
      const store = path.join(dir, legacy ? 'att' : 'attachments');
      const meta = readJson(path.join(dir, META_FILE));
      if (!meta) throw new RefError(say('tasks.fetchFirst', { input }));
      const tracker = requireTracker(meta.tracker, { anonymous: true });
      const wanted = flags._.slice(1).map((n) => n.toLowerCase());
      const files = (meta.attachments || []).filter((a) => a.type !== 'link').filter((a) => (wanted.length ? wanted.some((w) => a.name.toLowerCase().includes(w)) : flags.all || isImage(a.name, a.type)));
      if (!files.length) {
        print(wanted.length ? say('tasks.noMatch', { list: wanted.join(', ') }) : say('tasks.noImages'));
        return 0;
      }
      if (flags['dry-run']) {
        for (const a of files) print(say('tasks.wouldDownload', { name: a.name, dir: rel(store) }));
        print(say('tasks.downloadDry'));
        return 0;
      }
      const auth = tracker.auth(creds);
      const http = httpFor(tracker);
      const used = new Set();
      for (const a of files) {
        let name = path.basename(a.name).replace(/[^\w.@ -]+/g, '_') || `file-${a.id}`;
        if (used.has(name)) name = `${a.id}-${name}`;
        used.add(name);
        try {
          const sameOrigin = new URL(a.url).origin === auth.origin;
          const data = await http(a.url, { asBuffer: true, headers: sameOrigin ? auth.headers : {} });
          writeFileAtomic(path.join(store, name), data);
          print(`${rel(path.join(store, name))} (${humanSize(data.length)})`);
        } catch (error) {
          print(say('tasks.skipped', { name: a.name, error: error.message, url: a.url }));
        }
      }
      return 0;
    }

    case 'list': {
      if (flags.local) {
        const tasks = localTasks(root);
        if (flags.json) {
          print(JSON.stringify(tasks, null, 2));
          return 0;
        }
        if (!tasks.length) {
          print(say('tasks.noLocal'));
          return 0;
        }
        const branch = currentBranch(root);
        print(table(tasks.map((t) => [`${t.branch && t.branch === branch ? '*' : ' '}${t.id}`, t.status, t.title, t.branch, t.next, t.updated]), [' id', say('tasks.colStatus'), say('tasks.colTitle'), say('tasks.colBranch'), say('tasks.colNext'), say('tasks.colUpdated')]));
        return 0;
      }
      const names = flags.tracker ? [flags.tracker] : TRACKERS.filter(configured);
      if (!names.length) throw new RefError(say('tasks.noTracker', { file: creds.__file }));
      const all = [];
      for (const name of names) {
        const tracker = requireTracker(name);
        const items = await tracker.listMine(creds, httpFor(tracker));
        all.push(...items.map((i) => ({ tracker: name, ...i })));
      }
      if (flags.json) print(JSON.stringify(all, null, 2));
      else print(all.length ? table(all.map((i) => [i.key, i.status, i.title, i.project, formatDate(i.updated)]), [say('tasks.colKey'), say('tasks.colStatus'), say('tasks.colTitle'), say('tasks.colProject'), say('tasks.colUpdated')]) : say('tasks.nothingOpen'));
      return 0;
    }

    case 'comment-draft': {
      const input = flags._[0];
      if (!input) throw new RefError(say('tasks.usageComment'));
      const { dir, ref } = locate(input);
      const file = path.join(dir, 'COMMENT.md');
      if (!existsSync(file)) {
        const named = workflowValue(root, 'Base branch');
        const base = named && !branchProblem(named) ? named : '';
        const baseRef = base && git(['rev-parse', '--verify', '--quiet', ...revArgs([`origin/${base}`], { command: 'rev-parse' })], root) !== null ? `origin/${base}` : base;
        const commits = baseRef ? (git(['log', '--oneline', '--no-merges', '-n', '20', ...revArgs([`${baseRef}..HEAD`]), '--'], root) || '') : '';
        const skeleton = [
          `<!-- Comment draft for ${ref.key}. Lines inside HTML comments are never posted. -->`,
          commits ? `<!-- Commits on this branch:\n${commits}\n-->` : '',
          '## Done',
          '- ',
          '',
          '## How to check',
          '1. ',
          '',
          '## Open points',
          '- '
        ].filter((l) => l !== '').join('\n');
        if (flags['dry-run']) {
          print(say('tasks.commentDry', { file: rel(file) }));
          return 0;
        }
        writeFileAtomic(file, `${skeleton}\n`);
        print(say('tasks.commentCreated', { file: rel(file), input }));
        return 0;
      }
      const content = readFileSync(file, 'utf8');
      const body = stripComments(content).replace(/\n{3,}/g, '\n\n').trim();
      if (!flags.post) {
        print(`${rel(file)}:\n\n${body}`);
        return 0;
      }
      const meaningful = body.split('\n').filter((l) => l.trim() && !/^#+\s/.test(l) && !/^(-|\d+\.)\s*$/.test(l.trim()));
      if (!meaningful.length) throw new RefError(say('tasks.commentEmpty', { file: rel(file) }));
      const meta = readJson(path.join(dir, META_FILE));
      if (!meta?.ref) throw new RefError(say('tasks.fetchFirstTracker', { input }));
      const tracker = requireTracker(meta.tracker);
      const digest = shortHash(body);
      if ((meta.posted || []).some((p) => p.hash === digest) && !flags.force) throw new RefError(say('tasks.alreadyPosted'));
      if (!flags.yes || flags['dry-run']) {
        print(say('tasks.wouldPost', { label: tracker.label, key: meta.key, body }));
        return 0;
      }
      const url = await tracker.postComment(meta.ref, body, creds, httpFor(tracker));
      writeFileAtomic(path.join(dir, META_FILE), `${JSON.stringify({ ...meta, posted: [...(meta.posted || []), { at: new Date().toISOString(), hash: digest }] }, null, 2)}\n`);
      print(say(url ? 'tasks.postedUrl' : 'tasks.posted', { label: tracker.label, key: meta.key, url }));
      return 0;
    }

    case 'event': {
      const input = flags._[0];
      if (!input) throw new RefError(say('tasks.usageEvent'));
      const { dir } = locateLocal(input);
      const stateFile = path.join(dir, 'STATE.md');
      if (!existsSync(stateFile)) throw new RefError(say('tasks.noState', { file: rel(stateFile) }));
      print(JSON.stringify(completionEvent({
        state: readState(readFileSync(stateFile, 'utf8')),
        meta: readJson(path.join(dir, META_FILE)) || readJson(path.join(dir, SHARED_META_FILE)) || {},
        profile: readJson(path.join(root, '.skribly', 'project.json')) || {},
        outcome: flags._[1]
      }), null, 2));
      return 0;
    }

    case 'detect': {
      if (!repoRoot(cwd)) throw new RefError(say('tasks.notGit'));
      print(flags.json ? JSON.stringify(detectFacts(root), null, 2) : detect(root));
      return 0;
    }

    case 'check': {
      print(say(existsSync(creds.__file) ? 'tasks.credentials' : 'tasks.credentialsMissing', { file: creds.__file }));
      const warning = permissionWarning(creds.__file);
      if (warning) print(say('tasks.warning', { warning }));
      for (const name of TRACKERS) {
        const tracker = REGISTRY[name];
        if (!tracker.configured(creds)) {
          print(`${name.padEnd(8)} ${say('tasks.checkNotConfigured', { env: tracker.env })}`);
          continue;
        }
        if (flags.offline) {
          print(`${name.padEnd(8)} ${say('tasks.checkConfigured')}`);
          continue;
        }
        try {
          print(`${name.padEnd(8)} ${say('tasks.checkOk', { who: await tracker.whoami(creds, httpFor(tracker)) })}`);
        } catch (error) {
          print(`${name.padEnd(8)} ${say('tasks.checkError', { error: error.message })}`);
        }
      }
      return 0;
    }

    case 'help':
    case '--help':
    case '-h':
      print(say('tasks.help', { trackers: TRACKERS.join(', ') }));
      return 0;

    default:
      throw new RefError(say('tasks.unknownCommand', { command }));
  }
}

export function completionEvent({ state, meta = {}, profile = {}, outcome, now = new Date(), id = randomUUID() }) {
  const result = outcome || (['done', 'review'].includes(state.status) ? 'success' : state.status === 'blocked' ? 'failure' : 'skipped');
  if (!['success', 'failure', 'skipped'].includes(result)) throw new RefError('outcome must be success, failure or skipped', 'tasks.outcome');
  const issueKey = meta.key || null;
  const data = { taskId: state.task || meta.key || 'task', skill: 'task', issueKey, outcome: result };
  if (profile.tracker?.projectKey) data.projectId = profile.tracker.projectKey;
  if (state.title && !state.title.startsWith('<')) data.summary = state.title;
  return { specversion: '1.0', id, source: 'agent-skills', type: 'skills.task.completed', time: now.toISOString(), subject: issueKey || data.taskId, datacontenttype: 'application/json', data };
}

function messageOf(error, argv, env) {
  if (!error.key) return error.message;
  let lang = 'en';
  try { lang = pickLanguage(parseArgs(argv).lang, env); } catch {}
  return lang === 'en' ? error.message : text(lang)(error.key, error.values);
}

export async function main(argv, options = {}) {
  try {
    return await run(argv, options);
  } catch (error) {
    if (error instanceof TrackerError || error instanceof RefError) {
      console.error(`tasks: ${messageOf(error, argv, options.env)}`);
      return 1;
    }
    throw error;
  }
}

const isMain = () => {
  try { return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)); } catch { return false; }
};
if (isMain()) process.exitCode = await main(process.argv.slice(2));
