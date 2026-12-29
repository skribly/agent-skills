/*
 * This file adapts GitHub Issues data to the common task representation.
 * It also provides GitHub authentication and API configuration for task operations: GITHUB_TOKEN / GH_TOKEN, or the
 * token of a logged-in `gh` CLI. Public issues can be read without a token (low rate limit); everything else needs
 * one.
 */
import { runSync } from '../launch.mjs';
import { clean, linkedFiles, oneLine, withoutFinalSlashes } from '../lib/text.mjs';

const api = (c) => withoutFinalSlashes(String(c.GITHUB_API_URL || 'https://api.github.com'));
const web = (c) => (c.GITHUB_API_URL ? api(c).replace(/\/api\/v3$/, '') : 'https://github.com');

let ghToken;
export function token(c) {
  if (c.GITHUB_TOKEN || c.GH_TOKEN) return c.GITHUB_TOKEN || c.GH_TOKEN;
  if (process.env.AGENT_SKILLS_NO_GH) return '';
  if (ghToken === undefined) {
    const host = new URL(web(c)).host;
    const r = /^[A-Za-z0-9.-]+(:\d+)?$/.test(host) ? runSync('gh', ['auth', 'token', '--hostname', host], { encoding: 'utf8', timeout: 10_000 }) : null;
    ghToken = r && !r.error && r.status === 0 ? r.stdout.trim() : '';
  }
  return ghToken;
}

const headers = (c) => ({
  ...(token(c) ? { Authorization: `Bearer ${token(c)}` } : {}),
  Accept: 'application/vnd.github+json',
  'X-GitHub-Api-Version': '2022-11-28'
});

const UPLOAD = /^https:\/\/(github\.com\/user-attachments\/|(private-)?user-images\.githubusercontent\.com\/|github\.com\/[^/]+\/[^/]+\/assets\/)/;

export function toTask(issue, comments = [], repo = '', creds = {}) {
  const body = clean(issue.body);
  const all = [body, ...comments.map((c) => c.body || '')].join('\n');
  return {
    tracker: 'github',
    key: `${repo}#${issue.number}`,
    url: issue.html_url || `${web(creds)}/${repo}/issues/${issue.number}`,
    title: oneLine(issue.title),
    status: `${issue.state || ''}${issue.state_reason && issue.state_reason !== 'reopened' ? ` (${issue.state_reason})` : ''}`,
    updated: issue.updated_at || '',
    fields: [
      ['Repository', repo],
      ['Kind', issue.pull_request ? 'pull request' : 'issue'],
      ['Author', issue.user?.login || ''],
      ['Assignees', (issue.assignees || []).map((a) => a.login).join(', ')],
      ['Labels', (issue.labels || []).map((l) => (typeof l === 'string' ? l : l.name)).join(', ')],
      ['Milestone', oneLine(issue.milestone?.title)]
    ].filter(([, v]) => v),
    description: body,
    comments: comments
      .map((c) => ({ id: String(c.id), author: c.user?.login || '?', created: c.created_at || '', body: clean(c.body) }))
      .filter((c) => c.body),
    attachments: linkedFiles(all, (u) => UPLOAD.test(u)).map((f, i) => ({ id: `link-${i + 1}`, name: f.name, size: 0, type: '', url: f.url })),
    relations: []
  };
}

async function pages(http, url, c) {
  const items = [];
  for (let page = 1; page <= 30; page++) {
    const batch = await http(`${url}${url.includes('?') ? '&' : '?'}per_page=100&page=${page}`, { headers: headers(c) });
    items.push(...batch);
    if (batch.length < 100) break;
  }
  return items;
}

export default {
  name: 'github',
  label: 'GitHub',
  env: 'GITHUB_TOKEN (or `gh auth login`), optional GITHUB_API_URL for Enterprise',
  configured: (c) => Boolean(token(c)),
  anonymousFetch: true,
  auth: (c) => ({ origin: new URL(web(c)).origin, headers: token(c) ? { Authorization: `Bearer ${token(c)}` } : {} }),
  async fetchTask(ref, c, http) {
    const path = `${api(c)}/repos/${ref.project}/issues/${ref.number}`;
    const issue = await http(path, { headers: headers(c) });
    const comments = issue.comments ? await pages(http, `${path}/comments`, c) : [];
    return toTask(issue, comments, ref.project, c);
  },
  async listMine(c, http) {
    const items = await http(`${api(c)}/issues?filter=assigned&state=open&sort=updated&per_page=50`, { headers: headers(c) });
    return items.filter((i) => !i.pull_request).map((i) => ({
      key: `${i.repository?.full_name || ''}#${i.number}`, title: oneLine(i.title), status: i.state, project: i.repository?.full_name || '', updated: i.updated_at, url: i.html_url
    }));
  },
  async whoami(c, http) {
    return (await http(`${api(c)}/user`, { headers: headers(c) })).login || '?';
  },
  async postComment(ref, body, c, http) {
    const created = await http(`${api(c)}/repos/${ref.project}/issues/${ref.number}/comments`, {
      method: 'POST', headers: { ...headers(c), 'Content-Type': 'application/json' }, body: JSON.stringify({ body })
    });
    return created.html_url || '';
  }
};
