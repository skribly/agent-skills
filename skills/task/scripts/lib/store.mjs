/*
 * This file stores fetched tasks and metadata under the repository task directory.
 * It renders task documents, tracks changes, and lists locally available tasks.
 * A task folder on disk holds TASK.md and meta.json in v1 of the task file format, the one the Skribly Agent and the
 * Skribly Tracker write (`# KEY — title`, a list of facts, `## Description`), and `.fetch.json`, what this script needs
 * to say only what changed. meta.json is shared: keys of another tool stay in it. What people typed in a tracker stands
 * as a quote, so a typed line can never open a section of the file. STATE.md is read in both forms, the front matter of
 * templates/STATE.md and the lines the Agent writes (`Etap:`, `Następny krok:`).
 */
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { LEGACY_TASKS_DIR, NOT_TASKS, TASK_FOLDERS, TASKS_DIR } from '../task-paths.mjs';
import { git } from './git.mjs';
import { formatDate, humanSize, oneLine, shortHash } from './text.mjs';

export const META_FILE = '.fetch.json';
export const SHARED_META_FILE = 'meta.json';
const AGENT_SECTIONS = ['## Załączniki', '## Zasady projektu (AGENTS.md)', '## Profil projektu (.skribly/project.json)', '## Dodatkowe zasady (rozszerzenia Skribly)'];
const STAGES = { analiza: 'planning', implementacja: 'in-progress', weryfikacja: 'review', gotowe: 'done' };

export function readJson(file) {
  try { return JSON.parse(readFileSync(file, 'utf8')); } catch { return null; }
}

export function writeFileAtomic(file, content) {
  mkdirSync(path.dirname(file), { recursive: true });
  const fresh = `${file}.${process.pid}.tmp`;
  try {
    writeFileSync(fresh, content, { flag: 'wx' });
    renameSync(fresh, file);
  } catch (error) {
    rmSync(fresh, { force: true });
    throw error;
  }
}

export function ensureExcluded(root, base = TASKS_DIR) {
  if (git(['check-ignore', '-q', `${base}/x`], root) !== null) return false;
  const rel = git(['rev-parse', '--git-path', 'info/exclude'], root);
  if (!rel) return false;
  const file = path.resolve(root, rel);
  const current = existsSync(file) ? readFileSync(file, 'utf8') : '';
  if (current.split(/\r?\n/).some((l) => l.trim() === `/${base}/`)) return false;
  mkdirSync(path.dirname(file), { recursive: true });
  appendFileSync(file, `${current && !current.endsWith('\n') ? '\n' : ''}/${base}/\n`);
  return true;
}

export const quoted = (text) => String(text ?? '').trim().split(/\r\n|\r|\n/).map((line) => (line.trim() ? `> ${line}` : '>')).join('\n');

const commentBlock = (c) => `### ${oneLine(c.author)} · ${formatDate(c.created) || '?'}\n\n${quoted(c.body)}`;

export function renderComments(comments) {
  return comments.map(commentBlock).join('\n\n');
}

export function keptSections(text) {
  const lines = String(text ?? '').split(/\r?\n/);
  const at = lines.findIndex((line) => AGENT_SECTIONS.includes(line.trimEnd()));
  return at < 0 ? '' : lines.slice(at).join('\n').trim();
}

export function renderTask(task, fetchedAt = new Date(), { kept = '' } = {}) {
  const lines = [
    `# ${oneLine(task.key)} — ${oneLine(task.title) || '?'}`,
    '',
    `- Tracker: ${task.tracker}${task.url ? ` (${oneLine(task.url)})` : ''}`
  ];
  if (task.status) lines.push(`- Status: ${oneLine(task.status)}`);
  if (task.updated) lines.push(`- Updated: ${formatDate(task.updated)}`);
  for (const [k, v] of task.fields ?? []) lines.push(`- ${oneLine(k)}: ${oneLine(v)}`);
  if (task.relations?.length) lines.push(`- Related: ${oneLine(task.relations.join('; '))}`);
  lines.push(`- ${task.tracker === 'local' ? 'Created' : 'Fetched'}: ${fetchedAt.toISOString()}`);
  lines.push('', '## Description', '', String(task.description ?? '').trim() ? quoted(task.description) : '_(empty)_');
  if (task.attachments?.length) {
    lines.push('', `## Attachments (${task.attachments.length})`, '');
    for (const a of task.attachments) lines.push(`- ${oneLine(a.name)}${a.size ? ` (${humanSize(a.size)}${a.type ? `, ${oneLine(a.type)}` : ''})` : ''}${a.type === 'link' ? `: ${oneLine(a.url)}` : ''}`);
    lines.push('', 'Download when needed: `tasks attachments <id> [name...]`');
  }
  if (task.comments) lines.push('', `## Comments (${task.comments.length})`);
  if (task.comments?.length) lines.push('', 'Newer comments override the description.', '', renderComments(task.comments));
  if (kept) lines.push('', kept);
  return `${lines.join('\n').trim()}\n`;
}

export function sharedMeta(task, known) {
  const before = known && typeof known === 'object' && !Array.isArray(known) ? known : {};
  const own = before.trackerId && (before.trackerId === 'local') === (task.tracker === 'local') ? before.trackerId : task.tracker;
  return { ...before, key: task.key, title: oneLine(task.title) || task.key, url: /^https?:\/\//.test(task.url ?? '') ? task.url : '', trackerId: own };
}

export const metaFor = (task, ref, fetchedAt = new Date()) => ({
  tracker: task.tracker,
  ref,
  key: task.key,
  url: task.url,
  title: task.title,
  status: task.status,
  updated: task.updated,
  fetchedAt: fetchedAt.toISOString(),
  descriptionHash: shortHash(task.description),
  commentIds: task.comments.map((c) => c.id),
  attachments: task.attachments.map((a) => ({ id: a.id, name: a.name, url: a.url, type: a.type, size: a.size }))
});

export function diffTask(previous, task) {
  if (!previous) return { first: true, newComments: task.comments, descriptionChanged: false, statusChange: null, newAttachments: task.attachments };
  const seen = new Set(previous.commentIds || []);
  const seenFiles = new Set((previous.attachments || []).map((a) => a.id));
  return {
    first: false,
    newComments: task.comments.filter((c) => !seen.has(c.id)),
    descriptionChanged: previous.descriptionHash !== shortHash(task.description),
    titleChange: previous.title !== task.title ? { from: previous.title, to: task.title } : null,
    statusChange: previous.status !== task.status ? { from: previous.status, to: task.status } : null,
    newAttachments: task.attachments.filter((a) => !seenFiles.has(a.id))
  };
}

export function frontmatter(text) {
  const match = String(text).match(/^---\r?\n([\s\S]*?)\r?\n---/);
  if (!match) return {};
  const out = {};
  for (const line of match[1].split(/\r?\n/)) {
    const m = line.match(/^([\w-]+):\s*(.*)$/);
    if (m) out[m[1]] = m[2].trim();
  }
  return out;
}

export function readState(text) {
  const own = frontmatter(text);
  if (Object.keys(own).length) return own;
  const line = (...names) => names.map((n) => String(text).match(new RegExp(`^${n}:[ \\t]*(.+)$`, 'mi'))?.[1].trim()).find(Boolean) ?? '';
  const stage = line('Etap', 'Stage').toLowerCase();
  return { status: STAGES[stage] ?? stage, next: line('Następny krok', 'Next step') };
}

const headingOf = (text) => (text.match(/^# (?:\S+ [—–-] |[^:\n]+: )?(.+)$/m) || [])[1] ?? '';

function localTask(dir, name, base) {
  const file = (n) => path.join(dir, n);
  const read = (n) => { try { return readFileSync(file(n), 'utf8'); } catch { return ''; } };
  const known = ['STATE.md', 'TASK.md', META_FILE, SHARED_META_FILE, 'NOTES.md', 'SPEC.md'].some((n) => existsSync(file(n)));
  if (base === LEGACY_TASKS_DIR && !known) return null;
  const state = readState(read('STATE.md'));
  const meta = readJson(file(META_FILE)) || {};
  const shared = readJson(file(SHARED_META_FILE)) || {};
  if (shared.archived) return null;
  const mtime = statSync(existsSync(file('STATE.md')) ? file('STATE.md') : dir).mtime;
  return {
    id: name,
    title: state.title || shared.title || meta.title || headingOf(read('TASK.md')),
    status: state.status || (meta.key ? 'fetched' : 'new'),
    branch: state.branch || shared.branch || '',
    next: state.next || '',
    updated: state.updated || formatDate(mtime),
    mtime: mtime.getTime(),
    dir: `${base}/${name}`
  };
}

export function localTasks(root) {
  const found = new Map();
  for (const base of TASK_FOLDERS) {
    const dir = path.join(root, ...base.split('/'));
    let names = [];
    try { names = readdirSync(dir); } catch { continue; }
    for (const name of names) {
      if (/^[._]/.test(name) || found.has(name) || (base === LEGACY_TASKS_DIR && NOT_TASKS.includes(name))) continue;
      const at = path.join(dir, name);
      let task = null;
      try { task = statSync(at).isDirectory() ? localTask(at, name, base) : null; } catch { continue; }
      if (task) found.set(name, task);
    }
  }
  return [...found.values()].sort((a, b) => b.mtime - a.mtime);
}
