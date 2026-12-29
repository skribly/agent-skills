/*
 * This file adapts GitLab Issues and notes to the common task representation.
 * It supplies GitLab API configuration and authentication for task operations.
 * GitLab Issues (REST v4). Auth: PRIVATE-TOKEN. GITLAB_URL defaults to https://gitlab.com.
 */
import { clean, linkedFiles, oneLine, withoutFinalSlashes } from '../lib/text.mjs';

const base = (c) => withoutFinalSlashes(String(c.GITLAB_URL || 'https://gitlab.com'));
const headers = (c) => ({ 'PRIVATE-TOKEN': c.GITLAB_TOKEN });

export function toTask(issue, notes = [], project = '', creds = {}) {
  const projectUrl = (issue.web_url || '').split('/-/')[0] || `${base(creds)}/${project}`;
  const absolute = (u) => (u.startsWith('/uploads/') ? `${projectUrl}${u}` : u);
  const description = clean(issue.description);
  const comments = notes
    .filter((n) => !n.system)
    .map((n) => ({ id: String(n.id), author: n.author?.username || n.author?.name || '?', created: n.created_at || '', body: clean(n.body) }))
    .filter((n) => n.body);
  const all = [description, ...comments.map((c) => c.body)].join('\n');
  return {
    tracker: 'gitlab',
    key: `${project}#${issue.iid}`,
    url: issue.web_url || `${projectUrl}/-/issues/${issue.iid}`,
    title: oneLine(issue.title),
    status: oneLine(issue.state),
    updated: issue.updated_at || '',
    fields: [
      ['Project', project],
      ['Author', issue.author?.username || ''],
      ['Assignees', (issue.assignees || []).map((a) => a.username).join(', ')],
      ['Labels', (issue.labels || []).join(', ')],
      ['Milestone', oneLine(issue.milestone?.title)],
      ['Due', issue.due_date || ''],
      ['Weight', issue.weight != null ? String(issue.weight) : '']
    ].filter(([, v]) => v),
    description,
    comments,
    attachments: linkedFiles(all, (u) => u.startsWith('/uploads/') || /\/uploads\/[0-9a-f]{16,}\//.test(u))
      .map((f, i) => ({ id: `upload-${i + 1}`, name: f.name, size: 0, type: '', url: absolute(f.url) })),
    relations: []
  };
}

async function allNotes(c, http, project, iid) {
  const notes = [];
  for (let page = 1; page <= 30; page++) {
    const batch = await http(`${base(c)}/api/v4/projects/${encodeURIComponent(project)}/issues/${iid}/notes?sort=asc&order_by=created_at&per_page=100&page=${page}`, { headers: headers(c) });
    notes.push(...batch);
    if (batch.length < 100) break;
  }
  return notes;
}

export default {
  name: 'gitlab',
  label: 'GitLab',
  env: 'GITLAB_TOKEN, optional GITLAB_URL (default https://gitlab.com)',
  configured: (c) => Boolean(c.GITLAB_TOKEN),
  auth: (c) => ({ origin: new URL(base(c)).origin, headers: headers(c) }),
  async fetchTask(ref, c, http) {
    const issue = await http(`${base(c)}/api/v4/projects/${encodeURIComponent(ref.project)}/issues/${ref.number}`, { headers: headers(c) });
    return toTask(issue, await allNotes(c, http, ref.project, ref.number), ref.project, c);
  },
  async listMine(c, http) {
    const items = await http(`${base(c)}/api/v4/issues?scope=assigned_to_me&state=opened&order_by=updated_at&per_page=50`, { headers: headers(c) });
    return items.map((i) => {
      const project = (i.references?.full || '').split('#')[0] || (i.web_url || '').replace(`${base(c)}/`, '').split('/-/')[0];
      return { key: `${project}#${i.iid}`, title: oneLine(i.title), status: i.state, project, updated: i.updated_at, url: i.web_url };
    });
  },
  async whoami(c, http) {
    return (await http(`${base(c)}/api/v4/user`, { headers: headers(c) })).username || '?';
  },
  async postComment(ref, body, c, http) {
    await http(`${base(c)}/api/v4/projects/${encodeURIComponent(ref.project)}/issues/${ref.number}/notes`, {
      method: 'POST', headers: { ...headers(c), 'Content-Type': 'application/json' }, body: JSON.stringify({ body })
    });
    return `${base(c)}/${ref.project}/-/issues/${ref.number}`;
  }
};
