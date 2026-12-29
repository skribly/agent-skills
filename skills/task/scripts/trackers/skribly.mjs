/*
 * This file adapts Skribly Tracker issue data to the common task representation.
 * It configures authenticated REST requests and formats issue fields and comments.
 * Skribly Tracker REST API v1 (JSON, Markdown bodies). Auth: Sanctum personal access token (Bearer).
 */
import { clean, oneLine, withoutFinalSlashes } from '../lib/text.mjs';

const base = (c) => withoutFinalSlashes(String(c.SKRIBLY_TRACKER_URL || ''));
const api = (c) => `${base(c)}/api/v1`;
const authHeaders = (c) => ({ Authorization: `Bearer ${c.SKRIBLY_TRACKER_TOKEN}` });
const headers = (c) => ({ ...authHeaders(c), Accept: 'application/json' });
const name = (x) => oneLine(x?.name);
const hours = (h) => (h != null && Number(h) > 0 ? `${Number(h)} h` : '');
const webUrl = (c, key) => `${base(c)}/issues/${key}`;

export function toTask(issue, creds = {}) {
  const fields = [
    ['Project', name(issue.project)],
    ['Type', name(issue.type)],
    ['Priority', name(issue.priority)],
    ['Reporter', name(issue.reporter)],
    ['Assignee', name(issue.assignee)],
    ['Labels', (issue.labels || []).map(oneLine).filter(Boolean).join(', ')],
    ['Due', issue.due_date || ''],
    ['Estimated', hours(issue.estimate_hours)],
    ['Spent', hours(issue.spent_hours)]
  ].filter(([, value]) => value);
  const relations = [
    ...(issue.parent ? [`parent ${issue.parent.key} ${oneLine(issue.parent.title)}`.trim()] : []),
    ...(issue.subtasks || []).map((s) => `subtask ${s.key} ${oneLine(s.title)}${s.status ? ` [${oneLine(s.status?.name ?? s.status)}]` : ''}`.trim())
  ];
  return {
    tracker: 'skribly',
    key: issue.key,
    url: issue.url || webUrl(creds, issue.key),
    title: oneLine(issue.title),
    status: name(issue.status),
    updated: issue.updated_at || '',
    fields,
    description: clean(issue.description),
    comments: (issue.comments || [])
      .map((c) => ({ id: String(c.id), author: name(c.author) || '?', created: c.created_at || '', body: clean(c.body) }))
      .filter((c) => c.body)
      .sort((a, b) => String(a.created).localeCompare(String(b.created))),
    attachments: (issue.attachments || []).map((a) => ({
      id: String(a.id), name: a.name, size: a.size ?? 0, type: a.type || '', url: a.url
    })),
    relations
  };
}

export default {
  name: 'skribly',
  label: 'Skribly Tracker',
  env: 'SKRIBLY_TRACKER_URL, SKRIBLY_TRACKER_TOKEN',
  configured: (c) => Boolean(c.SKRIBLY_TRACKER_URL && c.SKRIBLY_TRACKER_TOKEN),
  auth: (c) => ({ origin: new URL(base(c)).origin, headers: authHeaders(c) }),
  async fetchTask(ref, c, http) {
    const data = await http(`${api(c)}/issues/${encodeURIComponent(ref.key)}`, { headers: headers(c) });
    return toTask(data.data || {}, c);
  },
  async listMine(c, http) {
    const data = await http(`${api(c)}/issues?assignee=me&status=open&sort=-updated&per_page=50`, { headers: headers(c) });
    return (data.data || []).map((i) => ({
      key: i.key, title: oneLine(i.title), status: name(i.status), project: oneLine(i.project?.key), updated: i.updated_at, url: i.url || webUrl(c, i.key)
    }));
  },
  async whoami(c, http) {
    const data = await http(`${api(c)}/me`, { headers: headers(c) });
    return oneLine(data.data?.name) || data.data?.email || '?';
  },
  async postComment(ref, body, c, http) {
    await http(`${api(c)}/issues/${encodeURIComponent(ref.key)}/comments`, {
      method: 'POST',
      headers: { ...headers(c), 'Content-Type': 'application/json' },
      body: JSON.stringify({ body })
    });
    return webUrl(c, ref.key);
  }
};
