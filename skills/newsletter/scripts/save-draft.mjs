#!/usr/bin/env node
/*
 * Saves a checked newsletter issue as a draft on the Skribly Newsletter server, through its MCP endpoint, when
 * NEWSLETTER_API (the server's base URL, https or a local address) and NEWSLETTER_TOKEN (a scoped token) are set.
 * Without them it saves nothing and says the files are the draft. It runs check-issue first and refuses an issue
 * with errors or with any status other than draft, and refuses a tool whose name sends, approves or publishes: it
 * only ever saves a draft. The MCP tool is the one named by NEWSLETTER_DRAFT_TOOL, else the one tool whose name
 * holds "draft"; its arguments are fitted to the tool's input schema from number, slug, folder, date, title, lead,
 * topics, pl and en (the full text of pl.md and en.md). The token is sent only in the Authorization header and never
 * printed.
 * Usage: node save-draft.mjs <issue folder> [--dry-run] [--timeout 20000]
 * Exit codes: 0 saved or files only, 1 refused or the server failed, 2 usage error.
 */

import { readFileSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkIssue, parseFrontMatter } from './check-issue.mjs';

export const PROTOCOL = '2025-06-18';
const CLIENT = { name: 'agent-skills-newsletter', version: '0.2.0' };
const FORBIDDEN_TOOL = /send|approve|publish|schedule|delete/i;

const HELP = `save-draft: save a checked issue as a draft on the newsletter server (never sends)

Usage: node save-draft.mjs <issue folder> [--dry-run] [--timeout 20000]
  --dry-run       check and show what would be saved, contact nothing
Environment: NEWSLETTER_API (base URL), NEWSLETTER_TOKEN (scoped token), NEWSLETTER_DRAFT_TOOL (optional tool name).
Without NEWSLETTER_API and NEWSLETTER_TOKEN only the files are the draft.`;

export function parseArgs(argv) {
  const opts = { dir: null, dryRun: false, timeout: 20000 };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--help' || a === '-h') opts.help = true;
    else if (a === '--dry-run') opts.dryRun = true;
    else if (a === '--timeout') {
      opts.timeout = Number(argv[++i]);
      if (!Number.isInteger(opts.timeout) || opts.timeout < 100) throw new Error('--timeout must be at least 100 ms');
    } else if (a.startsWith('--')) throw new Error(`unknown argument ${a}`);
    else if (opts.dir) throw new Error('give one issue folder');
    else opts.dir = path.resolve(a);
  }
  if (!opts.help && !opts.dir) throw new Error('give the issue folder');
  return opts;
}

function withoutFinalSlashes(value) {
  let end = value.length;
  while (end > 0 && value[end - 1] === '/') end -= 1;
  return value.slice(0, end);
}

export function endpoint(base) {
  let u;
  try {
    u = new URL(base);
  } catch {
    throw new Error('NEWSLETTER_API is not a URL');
  }
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname);
  if (u.protocol !== 'https:' && !(u.protocol === 'http:' && local))
    throw new Error('NEWSLETTER_API must be https (http only for localhost)');
  if (u.username || u.password) throw new Error('NEWSLETTER_API must not hold a user name or password');
  if (!/\/mcp\/?$/.test(u.pathname)) u.pathname = `${withoutFinalSlashes(u.pathname)}/mcp`;
  u.hash = '';
  return u.toString();
}

export function draftPayload(dir) {
  const pl = readFileSync(path.join(dir, 'pl.md'), 'utf8');
  const en = readFileSync(path.join(dir, 'en.md'), 'utf8');
  const front = parseFrontMatter(en).data || {};
  const folder = path.basename(dir);
  return {
    number: Number(front.number),
    slug: folder.replace(/^\d{4}-/, ''),
    folder,
    date: front.date,
    title: front.title,
    lead: front.lead,
    topics: front.topics,
    pl,
    en
  };
}

export function fitArguments(payload, schema) {
  const props = schema && typeof schema === 'object' ? schema.properties : null;
  if (!props || !Object.keys(props).length) return { args: payload, missing: [] };
  const args = {};
  for (const key of Object.keys(props)) if (payload[key] !== undefined) args[key] = payload[key];
  const missing = (schema.required || []).filter((k) => args[k] === undefined);
  return { args, missing };
}

export function pickTool(tools, wanted) {
  const names = tools.map((t) => t.name);
  if (wanted) {
    const tool = tools.find((t) => t.name === wanted);
    if (!tool) throw new Error(`the server has no tool "${wanted}" (it has ${names.join(', ') || 'none'})`);
    if (FORBIDDEN_TOOL.test(tool.name)) throw new Error(`refusing tool "${tool.name}": this script only saves drafts`);
    return tool;
  }
  const drafts = tools.filter((t) => /draft/i.test(t.name) && !FORBIDDEN_TOOL.test(t.name));
  if (drafts.length !== 1)
    throw new Error(
      `${drafts.length ? 'several' : 'no'} draft tools on the server (${names.join(', ') || 'none'}); set NEWSLETTER_DRAFT_TOOL`
    );
  return drafts[0];
}

export function readRpc(text, contentType, id) {
  if (/text\/event-stream/i.test(contentType || '')) {
    for (const event of String(text).split(/\r?\n\r?\n/)) {
      const data = event
        .split(/\r?\n/)
        .filter((l) => l.startsWith('data:'))
        .map((l) => l.slice(5).trimStart())
        .join('\n');
      if (!data) continue;
      try {
        const msg = JSON.parse(data);
        if (msg.id === id) return msg;
      } catch {
        continue;
      }
    }
    throw new Error('no answer in the event stream');
  }
  const msg = JSON.parse(text);
  if (Array.isArray(msg)) return msg.find((m) => m.id === id);
  return msg;
}

export function mcpClient(url, token, { timeout, fetchImpl = fetch }) {
  let session = null;
  let version = null;
  let next = 1;
  const scrub = (s) => String(s).split(token).join('[token]');
  const post = async (body, expectAnswer) => {
    const headers = {
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream',
      authorization: `Bearer ${token}`,
      'user-agent': `${CLIENT.name}/${CLIENT.version}`
    };
    if (session) headers['mcp-session-id'] = session;
    if (version) headers['mcp-protocol-version'] = version;
    let res;
    try {
      res = await fetchImpl(url, { method: 'POST', headers, body: JSON.stringify(body), signal: AbortSignal.timeout(timeout) });
    } catch (err) {
      throw new Error(err?.name === 'TimeoutError' ? `no answer within ${timeout} ms` : scrub(err?.message || err));
    }
    const text = await res.text();
    if (res.status === 401 || res.status === 403) throw new Error(`the server refused the token (HTTP ${res.status})`);
    if (!res.ok) throw new Error(`HTTP ${res.status}: ${scrub(text.slice(0, 200))}`);
    if (res.headers.get('mcp-session-id')) session = res.headers.get('mcp-session-id');
    if (!expectAnswer) return null;
    const msg = readRpc(text, res.headers.get('content-type'), body.id);
    if (!msg) throw new Error(`no answer to ${body.method}`);
    if (msg.error) throw new Error(`${body.method}: ${scrub(msg.error.message || JSON.stringify(msg.error))}`);
    return msg.result;
  };
  const call = (method, params) => post({ jsonrpc: '2.0', id: next++, method, params }, true);
  return {
    async open() {
      const init = await call('initialize', { protocolVersion: PROTOCOL, capabilities: {}, clientInfo: CLIENT });
      version = init?.protocolVersion || PROTOCOL;
      await post({ jsonrpc: '2.0', method: 'notifications/initialized' }, false);
      return init;
    },
    async tools() {
      return (await call('tools/list', {}))?.tools || [];
    },
    callTool: (name, args) => call('tools/call', { name, arguments: args })
  };
}

export async function saveDraft(opts, env = process.env, { fetchImpl = fetch } = {}) {
  const check = checkIssue(opts.dir);
  if (!check.ok) return { code: 1, lines: ['refused: the issue has errors; run check-issue.mjs', ...check.errors] };
  if (check.status !== 'draft')
    return { code: 1, lines: [`refused: status is "${check.status}"; only a draft is saved, and only the owner approves`] };
  const payload = draftPayload(opts.dir);
  const name = payload.folder;
  if (!env.NEWSLETTER_API || !env.NEWSLETTER_TOKEN) {
    return {
      code: 0,
      lines: [`files only: ${name} is the draft (set NEWSLETTER_API and NEWSLETTER_TOKEN to save it on the server)`]
    };
  }
  let url;
  try {
    url = endpoint(env.NEWSLETTER_API);
  } catch (err) {
    return { code: 2, lines: [err.message] };
  }
  if (opts.dryRun) return { code: 0, lines: [`dry run: would save ${name} (${check.items} items) as a draft at ${url}`] };
  const client = mcpClient(url, env.NEWSLETTER_TOKEN, { timeout: opts.timeout, fetchImpl });
  try {
    await client.open();
    const tool = pickTool(await client.tools(), env.NEWSLETTER_DRAFT_TOOL);
    const { args, missing } = fitArguments(payload, tool.inputSchema);
    if (missing.length)
      return { code: 1, lines: [`refused: the tool "${tool.name}" needs ${missing.join(', ')}, which this script does not have`] };
    const result = await client.callTool(tool.name, args);
    const said = (result?.content || [])
      .filter((c) => c.type === 'text')
      .map((c) => c.text)
      .join(' ')
      .slice(0, 300);
    if (result?.isError) return { code: 1, lines: [`the server did not save ${name}: ${said || 'no reason given'}`] };
    return { code: 0, lines: [`saved ${name} as a draft with ${tool.name}${said ? `: ${said}` : ''}`] };
  } catch (err) {
    return { code: 1, lines: [`the server did not save ${name}: ${String(err.message).split(env.NEWSLETTER_TOKEN).join('[token]')}`] };
  }
}

async function main(argv) {
  let opts;
  try {
    opts = parseArgs(argv);
  } catch (err) {
    console.error(`save-draft: ${err.message}\n\n${HELP}`);
    return 2;
  }
  if (opts.help) {
    console.log(HELP);
    return 0;
  }
  const r = await saveDraft(opts);
  for (const line of r.lines) (r.code ? console.error : console.log)(line);
  return r.code;
}

const isMain = () => {
  try {
    return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
};

if (isMain()) main(process.argv.slice(2)).then((code) => (process.exitCode = code));
