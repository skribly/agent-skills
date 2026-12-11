/*
 * Where a project keeps its workflow file and its task folders while they move (decision D67). Task files of the
 * Skribly Agent live in `.skribly/tasks/<KEY>/`; the task skill still writes `.tasks/<id>/` until the task file spec
 * moves it, and `workflow.md` lives in `.tasks/` until that spec places it, so a reader looks in both and nothing here
 * writes. `workflowFile` returns `.skribly/workflow.md` when it exists, else `.tasks/workflow.md`, else null.
 * `taskFolder` returns the existing folder of a task, `.tasks/<id>/` first, then `.skribly/tasks/<id>/`, or the
 * `.tasks/<id>/` path when neither exists; `rel` is the path relative to the root with forward slashes.
 * Shared by several skills; edit shared/scripts/task-paths.mjs, never a copy.
 */
import { existsSync, statSync } from 'node:fs';
import path from 'node:path';

export const WORKFLOW_FILES = ['.skribly/workflow.md', '.tasks/workflow.md'];
export const TASK_FOLDERS = ['.tasks', '.skribly/tasks'];

const isFile = (p) => { try { return statSync(p).isFile(); } catch { return false; } };
const isDir = (p) => { try { return statSync(p).isDirectory(); } catch { return false; } };

export function workflowFile(root) {
  for (const rel of WORKFLOW_FILES) {
    const file = path.join(root, ...rel.split('/'));
    if (isFile(file)) return file;
  }
  return null;
}

export function taskFolder(root, id) {
  for (const base of TASK_FOLDERS) {
    const dir = path.join(root, ...base.split('/'), id);
    if (isDir(dir)) return { dir, rel: `${base}/${id}`, exists: true };
  }
  return { dir: path.join(root, TASK_FOLDERS[0], id), rel: `${TASK_FOLDERS[0]}/${id}`, exists: existsSync(path.join(root, TASK_FOLDERS[0], id)) };
}
