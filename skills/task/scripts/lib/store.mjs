/*
 * This file stores fetched tasks and metadata under the repository task directory.
 * It renders task documents, tracks changes, and lists locally available tasks.
 * .tasks/<id>/ on disk: TASK.md rendering, fetch metadata, change detection, local task listing.
 */
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { git } from './git.mjs';
import { formatDate, humanSize, shortHash } from './text.mjs';

export const TASKS_DIR = '.tasks';
export const META_FILE = '.fetch.json';

export const tasksRoot = (root) => path.join(root, TASKS_DIR);
export const taskDir = (root, name) => path.join(tasksRoot(root), name);

export function readJson(file) {
  try { return JSON.parse(readFileSync(file, 'utf8')); } catch { return null; }
}

export function writeFileAtomic(file, content) {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, content);
}

export function ensureExcluded(root) {
  if (git(['check-ignore', '-q', `${TASKS_DIR}/x`], root) !== null) return false;
  const rel = git(['rev-parse', '--git-path', 'info/exclude'], root);
  if (!rel) return false;
  const file = path.resolve(root, rel);
  const current = existsSync(file) ? readFileSync(file, 'utf8') : '';
  if (current.split(/\r?\n/).some((l) => l.trim() === `/${TASKS_DIR}/`)) return false;
  mkdirSync(path.dirname(file), { recursive: true });
  appendFileSync(file, `${current && !current.endsWith('\n') ? '\n' : ''}/${TASKS_DIR}/\n`);
  return true;
}

const commentBlock = (c) => `### ${formatDate(c.created) || '?'} · ${c.author}\n\n${c.body}`;

export function renderComments(comments) {
  return comments.map(commentBlock).join('\n\n');
}

export function renderTask(task, fetchedAt = new Date()) {
  const lines = [
    `# ${task.key}: ${task.title}`,
    '',
    `${task.url}`,
    `Status: ${task.status || '?'} · Tracker: ${task.tracker} · Updated: ${formatDate(task.updated) || '?'} · Fetched: ${formatDate(fetchedAt)}`
  ];
  if (task.fields.length) lines.push(task.fields.map(([k, v]) => `${k}: ${v}`).join(' · '));
  if (task.relations.length) lines.push(`Related: ${task.relations.join('; ')}`);
  lines.push('', '## Description', '', task.description || '_(empty)_');
  if (task.attachments.length) {
    lines.push('', `## Attachments (${task.attachments.length})`, '');
    for (const a of task.attachments) lines.push(`- ${a.name}${a.size ? ` (${humanSize(a.size)}${a.type ? `, ${a.type}` : ''})` : ''}${a.type === 'link' ? `: ${a.url}` : ''}`);
    lines.push('', 'Download when needed: `tasks attachments <id> [name...]`');
  }
  lines.push('', `## Comments (${task.comments.length})`);
  if (task.comments.length) lines.push('', 'Newer comments override the description.', '', renderComments(task.comments));
  return `${lines.join('\n').trim()}\n`;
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

export function localTasks(root) {
  const dir = tasksRoot(root);
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true })
    .filter((e) => e.isDirectory() && !e.name.startsWith('.') && !e.name.startsWith('_'))
    .map((e) => {
      const d = path.join(dir, e.name);
      const stateFile = path.join(d, 'STATE.md');
      const state = existsSync(stateFile) ? frontmatter(readFileSync(stateFile, 'utf8')) : {};
      const meta = readJson(path.join(d, META_FILE)) || {};
      const taskFile = path.join(d, 'TASK.md');
      const heading = existsSync(taskFile) ? (readFileSync(taskFile, 'utf8').match(/^# (?:[^:\n]+: )?(.+)$/m) || [])[1] : '';
      const mtime = statSync(existsSync(stateFile) ? stateFile : d).mtime;
      return {
        id: e.name,
        title: state.title || meta.title || heading || '',
        status: state.status || (meta.key ? 'fetched' : 'new'),
        branch: state.branch || '',
        next: state.next || '',
        updated: state.updated || formatDate(mtime),
        mtime: mtime.getTime()
      };
    })
    .sort((a, b) => b.mtime - a.mtime);
}
