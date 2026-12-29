/*
 * This file resolves user supplied issue references into tracker identities.
 * It recognizes tracker keys, URLs, aliases, and local task directory names.
 * Turns what the user typed (123, #123, ABC-12, owner/repo#7, an issue URL) into { tracker, key, ... }.
 */

export class RefError extends Error {
  constructor(message, key = '', values = {}) {
    super(message);
    this.key = key;
    this.values = values;
  }
}

const hostOf = (url) => {
  try { return new URL(url).host.toLowerCase(); } catch { return ''; }
};

export const TRACKERS = ['redmine', 'jira', 'github', 'gitlab', 'linear', 'skribly'];

const ALIASES = { skryba: 'skribly' };
export const canonicalTracker = (name) => {
  const lower = String(name ?? '').toLowerCase();
  return Object.hasOwn(ALIASES, lower) ? ALIASES[lower] : name;
};

const KEY_TRACKERS = ['jira', 'linear', 'skribly'];
const KEY_LABELS = { jira: 'Jira', linear: 'Linear', skribly: 'Skribly Tracker' };

export function resolveRef(input, ctx) {
  const raw = String(input || '').trim();
  if (!raw) throw new RefError('missing task id', 'tasks.refMissing');
  const creds = ctx.creds || {};
  const configured = ctx.configured || (() => false);
  const forced = ctx.tracker && ctx.tracker !== 'auto' ? canonicalTracker(ctx.tracker) : '';
  const workflowTracker = canonicalTracker(ctx.workflowTracker);
  const envTracker = canonicalTracker(creds.AGENT_SKILLS_TRACKER);
  if (forced && !TRACKERS.includes(forced)) throw new RefError(`unknown tracker "${forced}" (${TRACKERS.join(', ')})`, 'tasks.refTracker', { name: forced, list: TRACKERS.join(', ') });
  const origin = ctx.origin || null;
  const githubHost = creds.GITHUB_API_URL ? hostOf(String(creds.GITHUB_API_URL).replace(/\/api\/v3\/?$/, '')) : 'github.com';
  const gitlabHost = hostOf(creds.GITLAB_URL || 'https://gitlab.com');
  const skriblyHost = creds.SKRIBLY_TRACKER_URL ? hostOf(creds.SKRIBLY_TRACKER_URL) : '';
  const originKind = !origin ? '' : origin.host === githubHost ? 'github' : origin.host === gitlabHost || /gitlab/.test(origin.host) ? 'gitlab' : '';

  if (/^https?:\/\//i.test(raw)) {
    const u = new URL(raw);
    const host = u.host.toLowerCase();
    let m;
    if (skriblyHost && host === skriblyHost && (m = u.pathname.match(/\/issues\/([A-Z][A-Z0-9_]*-\d+)\/?$/i))) return { tracker: 'skribly', key: m[1].toUpperCase() };
    if ((m = u.pathname.match(/^\/(.+?)\/-\/(?:issues|work_items)\/(\d+)/))) return { tracker: 'gitlab', project: m[1], number: m[2], key: `${m[1]}#${m[2]}` };
    if ((m = u.pathname.match(/^\/([^/]+\/[^/]+)\/(?:issues|pull)\/(\d+)/)) && (host === githubHost || host === 'github.com')) return { tracker: 'github', project: m[1], number: m[2], key: `${m[1]}#${m[2]}` };
    if ((m = u.pathname.match(/\/browse\/([A-Z][A-Z0-9_]+-\d+)/i))) return { tracker: 'jira', key: m[1].toUpperCase() };
    if (host === 'linear.app' && (m = u.pathname.match(/\/issue\/([A-Z][A-Z0-9]+-\d+)/i))) return { tracker: 'linear', key: m[1].toUpperCase() };
    if ((m = u.pathname.match(/\/issues\/(\d+)/))) return { tracker: 'redmine', key: m[1] };
    throw new RefError(`unrecognised issue URL: ${raw}`, 'tasks.refUrl', { url: raw });
  }

  let m = raw.match(/^([\w.-]+(?:\/[\w.-]+)+)#(\d+)$/);
  if (m) {
    const tracker = forced || (originKind && configured(originKind) ? originKind : configured('github') && !configured('gitlab') ? 'github' : configured('gitlab') && !configured('github') ? 'gitlab' : originKind || 'github');
    return { tracker, project: m[1], number: m[2], key: `${m[1]}#${m[2]}` };
  }

  m = raw.match(/^([A-Za-z][A-Za-z0-9_]*)-(\d+)$/);
  if (m) {
    const key = `${m[1].toUpperCase()}-${m[2]}`;
    const preferred = forced || [workflowTracker, String(envTracker || '').toLowerCase()].find((t) => KEY_TRACKERS.includes(t)) || '';
    if (preferred) return { tracker: preferred, key };
    const candidates = KEY_TRACKERS.filter((t) => configured(t));
    if (candidates.length > 1) {
      const names = candidates.map((t) => KEY_LABELS[t]);
      const list = `${names.slice(0, -1).join(', ')} or ${names.at(-1)}`;
      throw new RefError(`${key} could be ${list}: pass --tracker ${KEY_TRACKERS.join('|')} or set "Tracker:" in .tasks/workflow.md`, 'tasks.refSeveral', { key, list: names.join(', '), trackers: KEY_TRACKERS.join('|') });
    }
    return { tracker: candidates[0] || 'jira', key };
  }

  m = raw.match(/^#?(\d+)$/);
  if (m) {
    const n = m[1];
    const pick = forced || workflowTracker || envTracker || '';
    const withRepo = (tracker) => {
      if (!origin?.path) throw new RefError(`${tracker} needs a repository: use owner/repo#${n} or run inside a clone with an origin remote`, 'tasks.refRepo', { tracker, number: n });
      return { tracker, project: origin.path, number: n, key: `${origin.path}#${n}` };
    };
    if (pick === 'github' || pick === 'gitlab') return withRepo(pick);
    if (pick === 'redmine') return { tracker: 'redmine', key: n };
    if (pick && pick !== 'none') throw new RefError(`a plain number does not identify a ${pick} issue; use its key, e.g. ABC-${n}`, 'tasks.refNumber', { tracker: pick, number: n });
    if (configured('redmine')) return { tracker: 'redmine', key: n };
    if (originKind && configured(originKind)) return withRepo(originKind);
    throw new RefError(`cannot tell which tracker #${n} belongs to: configure one (see "tasks check") or pass --tracker`, 'tasks.refUnclear', { number: n });
  }
  throw new RefError(`"${raw}" is not a task id. Free-text tasks do not need fetching.`, 'tasks.refText', { text: raw });
}

export function dirName(ref, origin) {
  if (ref.tracker === 'github' || ref.tracker === 'gitlab') {
    const same = origin?.path && origin.path.toLowerCase() === String(ref.project).toLowerCase();
    return same ? String(ref.number) : `${String(ref.project).split('/').pop()}-${ref.number}`.replace(/[^\w.-]+/g, '-');
  }
  return String(ref.key).replace(/[^\w.-]+/g, '-');
}
