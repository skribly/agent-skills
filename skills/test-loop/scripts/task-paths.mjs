/*
 * Where a project keeps its workflow file and its task folders (decision D67, v1 of the task file format). A task lives
 * in `.skribly/tasks/<safeKey>/`, the folder the Skribly Agent uses too. `.tasks/<id>/`, where version 0.6 and older
 * wrote, is still read for one release train: a task that has a folder there keeps it until it is closed, so nothing is
 * moved under an agent that is working. `.skryba/tasks/<safeKey>/` is the same for tasks an early Agent began.
 * `workflow.md` is `.skribly/workflow.md`, else `.tasks/workflow.md`, or null.
 * `taskFolder(root, id, key)` returns the folder of a task: `id` names it under `.tasks/`, `key` (the full key, by
 * default the id) elsewhere; the first one that exists, else where a new one goes. `rel` is the path relative to the
 * root with forward slashes, `legacy` says that it is under `.tasks/`. Plans, specs, repro loops and reviews share
 * `.tasks/` with old tasks and are never taken for one. Nothing here writes.
 * Shared by several skills; edit shared/scripts/task-paths.mjs, never a copy.
 */
import { statSync } from 'node:fs';
import path from 'node:path';

export const WORKFLOW_FILES = ['.skribly/workflow.md', '.tasks/workflow.md'];
export const TASKS_DIR = '.skribly/tasks';
export const LEGACY_TASKS_DIR = '.tasks';
export const TASK_FOLDERS = [LEGACY_TASKS_DIR, TASKS_DIR, '.skryba/tasks'];
export const NOT_TASKS = ['plans', 'specs', 'repro', 'reviews'];

const isFile = (p) => { try { return statSync(p).isFile(); } catch { return false; } };
const isDir = (p) => { try { return statSync(p).isDirectory(); } catch { return false; } };

export const safeKey = (key) => String(key)
  .replace(/[^\w.-]+/g, '-')
  .replace(/\.{2,}/g, '.')
  .replace(/^[-.]+/, '')
  .slice(0, 80)
  .replace(/[-.]+$/, '') || 'zadanie';

export function workflowFile(root) {
  for (const rel of WORKFLOW_FILES) {
    const file = path.join(root, ...rel.split('/'));
    if (isFile(file)) return file;
  }
  return null;
}

export function taskFolder(root, id, key = id) {
  const at = (base, name, exists) => ({ dir: path.join(root, ...base.split('/'), name), rel: `${base}/${name}`, exists, legacy: base === LEGACY_TASKS_DIR });
  for (const base of TASK_FOLDERS) {
    const name = base === LEGACY_TASKS_DIR ? String(id) : safeKey(key);
    if (base === LEGACY_TASKS_DIR && NOT_TASKS.includes(name)) continue;
    const found = at(base, name, true);
    if (isDir(found.dir)) return found;
  }
  return at(TASKS_DIR, safeKey(key), false);
}
