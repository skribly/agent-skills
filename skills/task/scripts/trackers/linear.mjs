/*
 * This file adapts Linear GraphQL issue data to the common task representation.
 * It defines the queries and request handling used by the Linear task integration.
 * Linear (GraphQL). Auth: personal API key in the Authorization header.
 */
import { TrackerError } from '../lib/http.mjs';
import { clean, linkedFiles, oneLine } from '../lib/text.mjs';

const ENDPOINT = 'https://api.linear.app/graphql';
const headers = (c) => ({ Authorization: c.LINEAR_API_KEY, 'Content-Type': 'application/json' });

const ISSUE = `query Issue($id: String!) {
  issue(id: $id) {
    id identifier title description url priorityLabel createdAt updatedAt dueDate estimate
    state { name type }
    team { name key }
    project { name }
    assignee { name }
    creator { name }
    labels { nodes { name } }
    parent { identifier title }
    children { nodes { identifier title } }
    attachments { nodes { id title url } }
    comments(first: 100) { nodes { id body createdAt user { name } } }
  }
}`;

const MINE = `query Mine {
  viewer {
    assignedIssues(first: 50, orderBy: updatedAt, filter: { state: { type: { nin: ["completed", "canceled"] } } }) {
      nodes { identifier title url updatedAt state { name } team { key } }
    }
  }
}`;

async function graphql(http, c, query, variables = {}) {
  const result = await http(ENDPOINT, { method: 'POST', headers: headers(c), body: JSON.stringify({ query, variables }) });
  if (result.errors?.length) throw new TrackerError(`Linear: ${result.errors.map((e) => e.message).join('; ')}`);
  return result.data || {};
}

export function toTask(issue) {
  const description = clean(issue.description);
  const comments = (issue.comments?.nodes || [])
    .map((c) => ({ id: String(c.id), author: oneLine(c.user?.name) || '?', created: c.createdAt || '', body: clean(c.body) }))
    .filter((c) => c.body)
    .sort((a, b) => String(a.created).localeCompare(String(b.created)));
  const uploads = linkedFiles([description, ...comments.map((c) => c.body)].join('\n'), (u) => /^https:\/\/uploads\.linear\.app\//.test(u));
  return {
    tracker: 'linear',
    key: issue.identifier,
    url: issue.url,
    title: oneLine(issue.title),
    status: oneLine(issue.state?.name),
    updated: issue.updatedAt || '',
    uid: issue.id,
    fields: [
      ['Team', oneLine(issue.team?.name)],
      ['Project', oneLine(issue.project?.name)],
      ['Priority', oneLine(issue.priorityLabel)],
      ['Creator', oneLine(issue.creator?.name)],
      ['Assignee', oneLine(issue.assignee?.name)],
      ['Labels', (issue.labels?.nodes || []).map((l) => l.name).join(', ')],
      ['Estimate', issue.estimate != null ? String(issue.estimate) : ''],
      ['Due', issue.dueDate || '']
    ].filter(([, v]) => v),
    description,
    comments,
    attachments: [
      ...uploads.map((f, i) => ({ id: `upload-${i + 1}`, name: f.name, size: 0, type: '', url: f.url })),
      ...(issue.attachments?.nodes || []).map((a) => ({ id: String(a.id), name: oneLine(a.title) || a.url, size: 0, type: 'link', url: a.url }))
    ],
    relations: [
      ...(issue.parent ? [`parent ${issue.parent.identifier} ${oneLine(issue.parent.title)}`] : []),
      ...(issue.children?.nodes || []).map((c) => `child ${c.identifier} ${oneLine(c.title)}`)
    ]
  };
}

export default {
  name: 'linear',
  label: 'Linear',
  env: 'LINEAR_API_KEY',
  configured: (c) => Boolean(c.LINEAR_API_KEY),
  auth: (c) => ({ origin: 'https://uploads.linear.app', headers: { Authorization: c.LINEAR_API_KEY } }),
  async fetchTask(ref, c, http) {
    const data = await graphql(http, c, ISSUE, { id: ref.key });
    if (!data.issue) throw new TrackerError(`Linear: issue ${ref.key} not found.`, 404);
    return toTask(data.issue);
  },
  async listMine(c, http) {
    const data = await graphql(http, c, MINE);
    return (data.viewer?.assignedIssues?.nodes || []).map((i) => ({
      key: i.identifier, title: oneLine(i.title), status: oneLine(i.state?.name), project: i.team?.key || '', updated: i.updatedAt, url: i.url
    }));
  },
  async whoami(c, http) {
    const data = await graphql(http, c, 'query { viewer { name email } }');
    return data.viewer?.name || data.viewer?.email || '?';
  },
  async postComment(ref, body, c, http) {
    const data = await graphql(http, c, ISSUE, { id: ref.key });
    const result = await graphql(http, c, 'mutation Comment($issueId: String!, $body: String!) { commentCreate(input: { issueId: $issueId, body: $body }) { success comment { url } } }', { issueId: data.issue?.id, body });
    if (!result.commentCreate?.success) throw new TrackerError('Linear: comment was not created.');
    return result.commentCreate.comment?.url || data.issue?.url || '';
  }
};
