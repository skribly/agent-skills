/*
 * Jira REST API v2 (Cloud and Server/Data Center). v2 returns wiki markup, converted to Markdown.
 * Auth: Cloud = e-mail + API token (Basic); Server/DC = personal access token (Bearer).
 */

import { TrackerError } from '../lib/http.mjs';
import { jiraToMarkdown, oneLine, withoutFinalSlashes } from '../lib/text.mjs';

const FIELDS = 'summary,description,status,priority,issuetype,project,assignee,reporter,created,updated,labels,components,fixVersions,duedate,attachment,issuelinks,subtasks,parent';
const base = (c) => withoutFinalSlashes(String(c.JIRA_URL || ''));
const headers = (c) => {
  if (c.JIRA_EMAIL && c.JIRA_API_TOKEN) return { Authorization: `Basic ${Buffer.from(`${c.JIRA_EMAIL}:${c.JIRA_API_TOKEN}`).toString('base64')}` };
  return { Authorization: `Bearer ${c.JIRA_PAT}` };
};
const who = (u) => oneLine(u?.displayName || u?.name);
const ref = (x) => (x ? `${x.key} ${oneLine(x.fields?.summary)}`.trim() : '');

export function toTask(issue, comments = [], creds = {}) {
  const f = issue.fields || {};
  const fields = [
    ['Project', oneLine(f.project?.name)],
    ['Type', oneLine(f.issuetype?.name)],
    ['Priority', oneLine(f.priority?.name)],
    ['Reporter', who(f.reporter)],
    ['Assignee', who(f.assignee)],
    ['Labels', (f.labels || []).join(', ')],
    ['Components', (f.components || []).map((x) => oneLine(x.name)).join(', ')],
    ['Fix versions', (f.fixVersions || []).map((x) => oneLine(x.name)).join(', ')],
    ['Due', f.duedate || '']
  ].filter(([, value]) => value);
  const relations = [
    ...(f.parent ? [`parent ${ref(f.parent)}`] : []),
    ...(f.issuelinks || []).map((l) => (l.outwardIssue ? `${l.type?.outward || 'relates to'} ${ref(l.outwardIssue)}` : l.inwardIssue ? `${l.type?.inward || 'relates to'} ${ref(l.inwardIssue)}` : '')).filter(Boolean),
    ...(f.subtasks || []).map((s) => `subtask ${ref(s)}`)
  ];
  return {
    tracker: 'jira',
    key: issue.key,
    url: `${base(creds)}/browse/${issue.key}`,
    title: oneLine(f.summary),
    status: oneLine(f.status?.name),
    updated: f.updated || '',
    fields,
    description: jiraToMarkdown(f.description),
    comments: comments
      .map((c) => ({ id: String(c.id), author: who(c.author) || '?', created: c.created || '', body: jiraToMarkdown(c.body) }))
      .filter((c) => c.body),
    attachments: (f.attachment || []).map((a) => ({ id: String(a.id), name: a.filename, size: a.size ?? 0, type: a.mimeType || '', url: a.content })),
    relations
  };
}

async function allComments(c, http, key) {
  const comments = [];
  for (let startAt = 0; startAt < 10_000;) {
    const page = await http(`${base(c)}/rest/api/2/issue/${encodeURIComponent(key)}/comment?startAt=${startAt}&maxResults=100&orderBy=created`, { headers: headers(c) });
    const batch = page.comments || [];
    comments.push(...batch);
    startAt += batch.length;
    if (!batch.length || startAt >= (page.total ?? 0)) break;
  }
  return comments;
}

export default {
  name: 'jira',
  label: 'Jira',
  env: 'JIRA_URL + JIRA_EMAIL + JIRA_API_TOKEN (Cloud) or JIRA_URL + JIRA_PAT (Server/DC)',
  configured: (c) => Boolean(c.JIRA_URL && ((c.JIRA_EMAIL && c.JIRA_API_TOKEN) || c.JIRA_PAT)),
  auth: (c) => ({ origin: new URL(base(c)).origin, headers: headers(c) }),
  async fetchTask(r, c, http) {
    const issue = await http(`${base(c)}/rest/api/2/issue/${encodeURIComponent(r.key)}?fields=${FIELDS}`, { headers: headers(c) });
    return toTask(issue, await allComments(c, http, issue.key), c);
  },
  async listMine(c, http) {
    const jql = encodeURIComponent('assignee = currentUser() AND resolution = Unresolved ORDER BY updated DESC');
    const query = `jql=${jql}&fields=summary,status,updated,project&maxResults=50`;
    let data;
    try {
      data = await http(`${base(c)}/rest/api/2/search/jql?${query}`, { headers: headers(c) });
    } catch (error) {
      if (!(error instanceof TrackerError) || ![404, 405, 410].includes(error.status)) throw error;
      data = await http(`${base(c)}/rest/api/2/search?${query}`, { headers: headers(c) });
    }
    return (data.issues || []).map((i) => ({
      key: i.key, title: oneLine(i.fields?.summary), status: oneLine(i.fields?.status?.name), project: oneLine(i.fields?.project?.name), updated: i.fields?.updated, url: `${base(c)}/browse/${i.key}`
    }));
  },
  async whoami(c, http) {
    const me = await http(`${base(c)}/rest/api/2/myself`, { headers: headers(c) });
    return me.displayName || me.name || me.emailAddress || '?';
  },
  async postComment(r, body, c, http) {
    await http(`${base(c)}/rest/api/2/issue/${encodeURIComponent(r.key)}/comment`, {
      method: 'POST',
      headers: { ...headers(c), 'Content-Type': 'application/json' },
      body: JSON.stringify({ body })
    });
    return `${base(c)}/browse/${r.key}`;
  }
};
