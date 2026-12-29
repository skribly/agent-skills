/*
 * This file adapts Redmine issue data to the common task representation.
 * It configures Redmine API requests and formats issue fields and descriptions.
 * Redmine REST API (JSON). Auth: X-Redmine-API-Key.
 */
import { clean, oneLine, withoutFinalSlashes } from '../lib/text.mjs';

const base = (c) => withoutFinalSlashes(String(c.REDMINE_URL || ''));
const headers = (c) => ({ 'X-Redmine-API-Key': c.REDMINE_API_KEY });
const name = (x) => oneLine(x?.name);

export function toTask(issue, creds = {}) {
  const fields = [
    ['Project', name(issue.project)],
    ['Type', name(issue.tracker)],
    ['Priority', name(issue.priority)],
    ['Author', name(issue.author)],
    ['Assignee', name(issue.assigned_to)],
    ['Version', name(issue.fixed_version)],
    ['Done', issue.done_ratio ? `${issue.done_ratio}%` : ''],
    ['Due', issue.due_date || ''],
    ['Estimated', issue.estimated_hours ? `${issue.estimated_hours} h` : ''],
    ...(issue.custom_fields || [])
      .map((f) => [oneLine(f.name), Array.isArray(f.value) ? f.value.filter(Boolean).join(', ') : oneLine(f.value)])
  ].filter(([, value]) => value);
  const relations = [
    ...(issue.parent ? [`parent #${issue.parent.id}`] : []),
    ...(issue.children || []).map((c) => `child #${c.id} ${oneLine(c.subject)}`),
    ...(issue.relations || []).map((r) => {
      const other = String(r.issue_id) === String(issue.id) ? r.issue_to_id : r.issue_id;
      return `${String(r.relation_type || 'relates').replace(/_/g, ' ')} #${other}`;
    })
  ];
  return {
    tracker: 'redmine',
    key: String(issue.id),
    url: `${base(creds)}/issues/${issue.id}`,
    title: oneLine(issue.subject),
    status: name(issue.status),
    updated: issue.updated_on || '',
    fields,
    description: clean(issue.description),
    comments: (issue.journals || [])
      .filter((j) => clean(j.notes))
      .map((j) => ({ id: String(j.id), author: name(j.user) || '?', created: j.created_on || '', body: clean(j.notes) })),
    attachments: (issue.attachments || []).map((a) => ({
      id: String(a.id), name: a.filename, size: a.filesize ?? 0, type: a.content_type || '', url: a.content_url
    })),
    relations
  };
}

export default {
  name: 'redmine',
  label: 'Redmine',
  env: 'REDMINE_URL, REDMINE_API_KEY',
  configured: (c) => Boolean(c.REDMINE_URL && c.REDMINE_API_KEY),
  auth: (c) => ({ origin: new URL(base(c)).origin, headers: headers(c) }),
  async fetchTask(ref, c, http) {
    const data = await http(`${base(c)}/issues/${encodeURIComponent(ref.key)}.json?include=journals,attachments,relations,children`, { headers: headers(c) });
    return toTask(data.issue || {}, c);
  },
  async listMine(c, http) {
    const data = await http(`${base(c)}/issues.json?assigned_to_id=me&status_id=open&sort=updated_on:desc&limit=50`, { headers: headers(c) });
    return (data.issues || []).map((i) => ({
      key: String(i.id), title: oneLine(i.subject), status: name(i.status), project: name(i.project), updated: i.updated_on, url: `${base(c)}/issues/${i.id}`
    }));
  },
  async whoami(c, http) {
    const data = await http(`${base(c)}/users/current.json`, { headers: headers(c) });
    return data.user?.login || `${data.user?.firstname ?? ''} ${data.user?.lastname ?? ''}`.trim() || '?';
  },
  async postComment(ref, body, c, http) {
    await http(`${base(c)}/issues/${encodeURIComponent(ref.key)}.json`, {
      method: 'PUT',
      headers: { ...headers(c), 'Content-Type': 'application/json' },
      body: JSON.stringify({ issue: { notes: body } })
    });
    return `${base(c)}/issues/${ref.key}`;
  }
};
