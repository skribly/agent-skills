/*
 * This file tests tracker adapters, task storage, reference parsing, and HTTP behavior.
 * It verifies credentials and mocked tracker operations for each supported integration.
 */

import assert from 'node:assert/strict'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { describe, it } from 'node:test'
import { loadCredentials, parseEnv } from '../skills/task/scripts/lib/credentials.mjs'
import { parseRemote } from '../skills/task/scripts/lib/git.mjs'
import { request } from '../skills/task/scripts/lib/http.mjs'
import { canonicalTracker, dirName, resolveRef, TRACKERS } from '../skills/task/scripts/lib/ref.mjs'
import { diffTask, metaFor, renderTask } from '../skills/task/scripts/lib/store.mjs'
import { jiraToMarkdown } from '../skills/task/scripts/lib/text.mjs'
import { REGISTRY, run } from '../skills/task/scripts/tasks.mjs'
import { toTask as githubTask } from '../skills/task/scripts/trackers/github.mjs'
import { toTask as gitlabTask } from '../skills/task/scripts/trackers/gitlab.mjs'
import { toTask as jiraTask } from '../skills/task/scripts/trackers/jira.mjs'
import { toTask as linearTask } from '../skills/task/scripts/trackers/linear.mjs'
import { toTask as redmineTask } from '../skills/task/scripts/trackers/redmine.mjs'
import skribly, { toTask as skriblyTask } from '../skills/task/scripts/trackers/skribly.mjs'
import { fakeFetch, fixture, git, initRepo, sandbox } from './helpers.mjs'

describe('tracker mappers (fixture JSON to the common task shape)', () => {
  it('redmine', () => {
    const t = redmineTask(fixture('redmine-issue.json').issue, { REDMINE_URL: 'https://redmine.example.test/' })
    assert.equal(t.key, '482')
    assert.equal(t.url, 'https://redmine.example.test/issues/482')
    assert.equal(t.status, 'In Progress')
    assert.equal(t.description, 'Steps:\n1. Add a product\n2. Set quantity to 0\n\nExpected: total 0.00')
    assert.deepEqual(
      t.comments.map((c) => c.id),
      ['1002'],
      'empty journal notes are dropped'
    )
    assert.deepEqual(
      t.attachments.map((a) => a.name),
      ['cart.png', 'log.txt']
    )
    assert.ok(t.fields.some(([k, v]) => k === 'Browser' && v === 'Safari 18'))
    assert.ok(!t.fields.some(([k]) => k === 'Release'), 'empty custom fields are dropped')
    assert.deepEqual(t.relations, ['parent #400', 'child #490 Add regression test', 'relates #470', 'blocks #455'])
  })

  it('jira (wiki markup to Markdown)', () => {
    const issue = fixture('jira-issue.json')
    const t = jiraTask(issue, fixture('jira-comments.json').comments, { JIRA_URL: 'https://jira.example.test' })
    assert.equal(t.key, 'SHOP-42')
    assert.equal(t.url, 'https://jira.example.test/browse/SHOP-42')
    assert.match(t.description, /^## Problem\nThe \*\*checkout\*\* button/)
    assert.match(t.description, /```javascript\nconst a = 1;\n```/)
    assert.match(t.description, /\[design\]\(https:\/\/design\.example\.test\/x\) and `\.btn-primary`/)
    assert.match(t.description, /\| Device \| Width \|\n\|---\|---\|/)
    assert.equal(t.comments.length, 1)
    assert.equal(t.comments[0].body, 'Reproduced on *Safari* only.')
    assert.deepEqual(t.relations, [
      'parent SHOP-1 Mobile polish',
      'is blocked by SHOP-40 Footer redesign',
      'subtask SHOP-43 Fix z-index'
    ])
    assert.equal(t.attachments[0].url, 'https://jira.example.test/rest/api/2/attachment/content/3001')
  })

  it('jira wiki edge cases', () => {
    assert.equal(jiraToMarkdown('* a\n** b\n# one'), '- a\n  - b\n1. one')
    assert.equal(jiraToMarkdown('{noformat}\n*raw*\n{noformat}'), '```\n*raw*\n```')
    assert.equal(jiraToMarkdown('{quote}\nsaid\n{quote}'), '> said')
  })

  it('github (template comments stripped, uploads become attachments)', () => {
    const t = githubTask(fixture('github-issue.json'), fixture('github-comments.json'), 'example-org/shop')
    assert.equal(t.key, 'example-org/shop#7')
    assert.equal(t.status, 'open')
    assert.doesNotMatch(t.description, /issue template/)
    assert.equal(t.comments.length, 1, 'blank comments dropped')
    assert.deepEqual(
      t.attachments.map((a) => a.name),
      ['screenshot', 'trace']
    )
    assert.ok(t.fields.some(([k, v]) => k === 'Labels' && v === 'bug, search'))
  })

  it('gitlab (system notes dropped, relative uploads made absolute)', () => {
    const t = gitlabTask(fixture('gitlab-issue.json'), fixture('gitlab-notes.json'), 'team/backend')
    assert.equal(t.key, 'team/backend#15')
    assert.deepEqual(
      t.comments.map((c) => c.id),
      ['71']
    )
    assert.equal(
      t.attachments[0].url,
      'https://gitlab.example.test/team/backend/uploads/0123456789abcdef0123456789abcdef/export.png'
    )
  })

  it('linear (comments sorted oldest first)', () => {
    const t = linearTask(fixture('linear-issue.json').data.issue)
    assert.equal(t.key, 'ENG-12')
    assert.deepEqual(
      t.comments.map((c) => c.id),
      ['c-1', 'c-2']
    )
    assert.deepEqual(
      t.attachments.map((a) => a.type),
      ['', 'link']
    )
    assert.deepEqual(t.relations, ['child ENG-13 Add metrics'])
  })

  it('skribly (Markdown kept, comments oldest first, hours and labels as fields)', () => {
    const t = skriblyTask(fixture('skribly-issue.json').data, { SKRIBLY_TRACKER_URL: 'https://tracker.example.test/' })
    assert.equal(t.tracker, 'skribly')
    assert.equal(t.key, 'DOCS-12')
    assert.equal(t.url, 'https://tracker.example.test/issues/DOCS-12')
    assert.equal(t.status, 'In progress')
    assert.equal(t.updated, '2026-10-20T09:30:00Z')
    assert.equal(t.description, 'Steps:\n1. Upload an image\n2. Set alt text and save\n\nExpected: alt text kept')
    assert.deepEqual(t.fields, [
      ['Project', 'Example Docs'],
      ['Type', 'Bug'],
      ['Priority', 'High'],
      ['Reporter', 'Anna Nowak'],
      ['Assignee', 'Piotr Wiśniewski'],
      ['Labels', 'backend, api'],
      ['Due', '2026-11-05'],
      ['Estimated', '4 h'],
      ['Spent', '1.5 h']
    ])
    assert.deepEqual(
      t.comments.map((c) => c.id),
      ['7', '8'],
      'sorted oldest first, blank bodies dropped'
    )
    assert.equal(t.comments[0].body, 'Also happens for **PDF** files.')
    assert.deepEqual(
      t.attachments.map((a) => [a.name, a.size, a.type]),
      [
        ['screen.png', 12345, 'image/png'],
        ['log.txt', 512, 'text/plain']
      ]
    )
    assert.deepEqual(t.relations, ['parent DOCS-3 Media library polish', 'subtask DOCS-14 Add regression test [To do]'])
  })

  it('skribly (sparse issue: no empty fields, web url built from the base)', () => {
    const t = skriblyTask(
      {
        key: 'DOCS-1',
        title: 'x',
        status: { name: 'To do' },
        assignee: null,
        reporter: null,
        parent: null,
        labels: [],
        estimate_hours: null,
        spent_hours: 0,
        due_date: null
      },
      { SKRIBLY_TRACKER_URL: 'http://localhost:8100/' }
    )
    assert.equal(t.url, 'http://localhost:8100/issues/DOCS-1')
    assert.deepEqual(t.fields, [])
    assert.deepEqual(t.relations, [])
    assert.deepEqual(t.comments, [])
  })
})

describe('task rendering and change detection', () => {
  const task = redmineTask(fixture('redmine-issue.json').issue, { REDMINE_URL: 'https://redmine.example.test' })

  it('renders a compact TASK.md', () => {
    const md = renderTask(task, new Date('2026-10-29T10:00:00Z'))
    assert.match(
      md,
      /^# 482 — Cart total ignores discount when quantity is zero\n\n- Tracker: redmine \(https:\/\/redmine\.example\.test\/issues\/482\)\n- Status: In Progress\n/
    )
    assert.match(md, /## Attachments \(2\)/)
    assert.match(md, /## Comments \(1\)/)
  })

  it('reports only new comments and real changes', () => {
    const meta = metaFor(task, { tracker: 'redmine', key: '482' })
    assert.equal(diffTask(meta, task).newComments.length, 0)
    const changed = {
      ...task,
      status: 'Feedback',
      description: `${task.description}\nmore`,
      comments: [...task.comments, { id: '1003', author: 'X', created: '', body: 'new' }]
    }
    const d = diffTask(meta, changed)
    assert.deepEqual(
      d.newComments.map((c) => c.id),
      ['1003']
    )
    assert.deepEqual(d.statusChange, { from: 'In Progress', to: 'Feedback' })
    assert.equal(d.descriptionChanged, true)
  })
})

describe('id resolution', () => {
  const origin = { host: 'github.com', path: 'example-org/shop' }
  const only =
    (...names) =>
    (n) =>
      names.includes(n)

  it('recognises URLs', () => {
    assert.deepEqual(resolveRef('https://github.com/a/b/issues/3', {}), {
      tracker: 'github',
      project: 'a/b',
      number: '3',
      key: 'a/b#3'
    })
    assert.deepEqual(resolveRef('https://gitlab.example.test/g/sub/p/-/issues/9', {}), {
      tracker: 'gitlab',
      project: 'g/sub/p',
      number: '9',
      key: 'g/sub/p#9'
    })
    assert.equal(resolveRef('https://acme.atlassian.net/browse/SHOP-42', {}).key, 'SHOP-42')
    assert.equal(resolveRef('https://linear.app/x/issue/ENG-12/slug', {}).tracker, 'linear')
    assert.equal(resolveRef('https://redmine.example.test/issues/482', {}).tracker, 'redmine')
  })

  it('picks a tracker for numbers and keys', () => {
    assert.equal(resolveRef('482', { configured: only('redmine') }).tracker, 'redmine')
    assert.deepEqual(resolveRef('#7', { origin, configured: only('github') }), {
      tracker: 'github',
      project: 'example-org/shop',
      number: '7',
      key: 'example-org/shop#7'
    })
    assert.equal(
      resolveRef('7', { workflowTracker: 'gitlab', origin: { host: 'gitlab.com', path: 'g/p' } }).project,
      'g/p'
    )
    assert.equal(resolveRef('ENG-12', { configured: only('linear') }).tracker, 'linear')
    assert.equal(resolveRef('shop-42', { configured: only('jira') }).key, 'SHOP-42')
    assert.throws(() => resolveRef('ENG-12', { configured: only('jira', 'linear') }), /Jira or Linear/)
    assert.throws(() => resolveRef('12', { configured: only() }), /cannot tell/)
  })

  it('resolves Skribly Tracker URLs and keys', () => {
    const creds = { SKRIBLY_TRACKER_URL: 'http://localhost:8100' }
    assert.deepEqual(resolveRef('http://localhost:8100/issues/docs-12', { creds }), {
      tracker: 'skribly',
      key: 'DOCS-12'
    })
    assert.throws(
      () => resolveRef('http://other.example.test/issues/DOCS-12', { creds }),
      /unrecognised issue URL/,
      'only the configured host'
    )
    assert.equal(
      resolveRef('https://redmine.example.test/issues/482', { creds }).tracker,
      'redmine',
      'numeric /issues/ URLs stay Redmine'
    )
    assert.equal(
      resolveRef('DOCS-12', { configured: only('skribly') }).tracker,
      'skribly',
      'the only key-style tracker'
    )
    assert.equal(resolveRef('DOCS-12', { configured: only('redmine', 'skribly') }).tracker, 'skribly')
    assert.equal(
      resolveRef('DOCS-12', { tracker: 'skribly', configured: only('jira', 'linear') }).tracker,
      'skribly',
      'forced'
    )
    assert.equal(
      resolveRef('DOCS-12', { workflowTracker: 'skribly', configured: only('jira', 'skribly') }).tracker,
      'skribly',
      'workflow Tracker:'
    )
    assert.equal(
      resolveRef('DOCS-12', { creds: { AGENT_SKILLS_TRACKER: 'skribly' }, configured: only('jira', 'skribly') })
        .tracker,
      'skribly',
      'AGENT_SKILLS_TRACKER'
    )
    assert.throws(
      () => resolveRef('DOCS-12', { configured: only('jira', 'skribly') }),
      /Jira or Skribly Tracker: pass --tracker jira\|linear\|skribly/
    )
    assert.throws(
      () => resolveRef('DOCS-12', { configured: only('jira', 'linear', 'skribly') }),
      /Jira, Linear or Skribly Tracker/
    )
    assert.throws(() => resolveRef('12', { tracker: 'skribly' }), /does not identify a skribly issue/)
  })

  it('names task folders', () => {
    assert.equal(dirName({ tracker: 'github', project: 'example-org/shop', number: '7' }, origin), '7')
    assert.equal(dirName({ tracker: 'github', project: 'other/api', number: '7' }, origin), 'api-7')
    assert.equal(dirName({ tracker: 'jira', key: 'SHOP-42' }), 'SHOP-42')
  })

  it('parses git remotes', () => {
    assert.deepEqual(parseRemote('git@github.com:example-org/shop.git'), {
      host: 'github.com',
      path: 'example-org/shop'
    })
    assert.deepEqual(parseRemote('https://gitlab.example.test/g/sub/p.git'), {
      host: 'gitlab.example.test',
      path: 'g/sub/p'
    })
    assert.deepEqual(parseRemote('ssh://git@gitlab.example.test:2222/g/p.git'), {
      host: 'gitlab.example.test',
      path: 'g/p'
    })
  })
})

describe('credentials', () => {
  it('drops a comment that follows a quoted value', () => {
    assert.deepEqual(parseEnv('A="abc" # token\nB=\'x y\' # c\nC="a#b"\nD="a\\"b" #x\n'), {
      A: 'abc',
      B: 'x y',
      C: 'a#b',
      D: 'a"b'
    })
  })

  it('reads empty, unicode, very long and unterminated values in linear time', () => {
    const started = Date.now()
    assert.deepEqual(parseEnv(''), {})
    assert.deepEqual(parseEnv('A=\nB=""\nC=\'\'\nD="żółć 😀" # k\n'), { A: '', B: '', C: '', D: 'żółć 😀' })
    assert.equal(parseEnv(`A="${'a'.repeat(2e6)}"`).A.length, 2e6)
    assert.equal(parseEnv(`A="${'a\\'.repeat(1e6)}`).A.startsWith('"a'), true)
    assert.equal(parseEnv(`A="${'\\"'.repeat(1e6)}" # c`).A.length, 1e6)
    assert.equal(parseEnv('A=b=c==\n').A, 'b=c==')
    assert.ok(Date.now() - started < 3000)
  })

  it('parses env files and lets the environment win', () => {
    assert.deepEqual(parseEnv('# c\nexport A=1\nB="two words"\nC=\'x\' \nD=plain # note\n'), {
      A: '1',
      B: 'two words',
      C: 'x',
      D: 'plain'
    })
    const box = sandbox()
    try {
      const file = path.join(box.dir, 'creds.env')
      writeFileSync(file, 'REDMINE_URL=https://from-file.example.test\nREDMINE_API_KEY=k\n')
      const creds = loadCredentials({
        ...box.env,
        AGENT_SKILLS_CREDENTIALS: file,
        REDMINE_URL: 'https://from-env.example.test'
      })
      assert.equal(creds.REDMINE_URL, 'https://from-env.example.test')
      assert.equal(creds.REDMINE_API_KEY, 'k')
    } finally {
      box.cleanup()
    }
  })
})

describe('http client', () => {
  it('never forwards credentials to another host on redirect', async () => {
    const calls = []
    const fetchImpl = async (url, init) => {
      calls.push({ url: String(url), headers: init.headers })
      if (String(url).startsWith('https://jira.example.test'))
        return new Response(null, {
          status: 302,
          headers: { location: 'https://media.example.test/file?token=signed' }
        })
      return new Response('png-bytes', { status: 200 })
    }
    const data = await request('https://jira.example.test/rest/api/2/attachment/content/1', {
      headers: { Authorization: 'Bearer secret' },
      asBuffer: true,
      fetchImpl
    })
    assert.equal(data.toString(), 'png-bytes')
    assert.equal(calls[0].headers.Authorization, 'Bearer secret')
    assert.equal(calls[1].headers.Authorization, undefined)
  })

  it('turns HTTP errors into readable messages', async () => {
    const fetchImpl = async () => new Response('nope', { status: 401 })
    await assert.rejects(
      request('https://x.example.test/a', { label: 'Redmine', fetchImpl, hint: 'Check the key.' }),
      /Redmine: access denied \(HTTP 401\)\. Check the key\./
    )
  })
})

describe('skribly adapter requests', () => {
  const creds = { SKRIBLY_TRACKER_URL: 'http://localhost:8100/', SKRIBLY_TRACKER_TOKEN: 'tok-123' }
  const http =
    (routes, calls) =>
    (url, opts = {}) =>
      request(url, { ...opts, label: 'Skribly Tracker', fetchImpl: fakeFetch(routes, calls) })

  it('is configured only with URL and token; auth covers attachment downloads', () => {
    assert.equal(skribly.configured(creds), true)
    assert.equal(skribly.configured({ SKRIBLY_TRACKER_URL: 'http://localhost:8100' }), false)
    assert.deepEqual(skribly.auth(creds), {
      origin: 'http://localhost:8100',
      headers: { Authorization: 'Bearer tok-123' }
    })
  })

  it('fetchTask reads /api/v1/issues/{key} with the bearer token', async () => {
    const calls = []
    const t = await skribly.fetchTask(
      { tracker: 'skribly', key: 'DOCS-12' },
      creds,
      http({ 'GET /api/v1/issues/DOCS-12': fixture('skribly-issue.json') }, calls)
    )
    assert.equal(t.key, 'DOCS-12')
    assert.equal(calls[0].url, 'http://localhost:8100/api/v1/issues/DOCS-12')
    assert.equal(calls[0].headers.Authorization, 'Bearer tok-123')
    assert.equal(calls[0].headers.Accept, 'application/json')
  })

  it('listMine asks for my open issues, most recently updated first', async () => {
    const calls = []
    const items = await skribly.listMine(creds, http({ 'GET /api/v1/issues?': fixture('skribly-issues.json') }, calls))
    const u = new URL(calls[0].url)
    assert.equal(u.pathname, '/api/v1/issues')
    assert.deepEqual(Object.fromEntries(u.searchParams), {
      assignee: 'me',
      status: 'open',
      sort: '-updated',
      per_page: '50'
    })
    assert.deepEqual(items[0], {
      key: 'DOCS-12',
      title: 'Media library drops alt text on save',
      status: 'In progress',
      project: 'DOCS',
      updated: '2026-10-20T09:30:00Z',
      url: 'https://tracker.example.test/issues/DOCS-12'
    })
    assert.deepEqual(
      items.map((i) => i.key),
      ['DOCS-12', 'API-3']
    )
  })

  it('whoami returns the user name from /me', async () => {
    const calls = []
    const me = await skribly.whoami(
      creds,
      http(
        {
          'GET /api/v1/me': {
            data: { id: 2, name: 'Piotr Wiśniewski', email: 'piotr@example.test', role: 'member', locale: 'pl' }
          }
        },
        calls
      )
    )
    assert.equal(me, 'Piotr Wiśniewski')
    assert.equal(calls[0].url, 'http://localhost:8100/api/v1/me')
  })

  it('postComment sends the Markdown body and returns the issue web URL', async () => {
    const calls = []
    const routes = {
      'POST /api/v1/issues/DOCS-12/comments': () =>
        new Response(JSON.stringify({ data: { id: 10, body: 'x' } }), { status: 201 })
    }
    const url = await skribly.postComment(
      { tracker: 'skribly', key: 'DOCS-12' },
      '## Done\n- fixed',
      creds,
      http(routes, calls)
    )
    assert.equal(url, 'http://localhost:8100/issues/DOCS-12')
    assert.equal(calls[0].method, 'POST')
    assert.equal(calls[0].headers['Content-Type'], 'application/json')
    assert.equal(calls[0].headers.Authorization, 'Bearer tok-123')
    assert.deepEqual(JSON.parse(calls[0].body), { body: '## Done\n- fixed' })
  })

  it('tasks fetch DOCS-12 uses Skribly Tracker when it is the only key-style tracker', async () => {
    const box = sandbox()
    try {
      initRepo(box.project, box.env)
      const env = { ...box.env, SKRIBLY_TRACKER_URL: 'http://localhost:8100', SKRIBLY_TRACKER_TOKEN: 'tok-123' }
      const calls = []
      const out = []
      const code = await run(['fetch', 'DOCS-12'], {
        cwd: box.project,
        env,
        fetchImpl: fakeFetch({ 'GET /api/v1/issues/DOCS-12': fixture('skribly-issue.json') }, calls),
        print: (...a) => out.push(a.join(' '))
      })
      assert.equal(code, 0)
      assert.match(
        out.join('\n'),
        /Saved .*DOCS-12.*TASK\.md: DOCS-12 "Media library drops alt text on save" \[In progress\] · 2 comment\(s\) · 2 attachment\(s\)/
      )
      assert.equal(
        JSON.parse(readFileSync(path.join(box.project, '.skribly', 'tasks', 'DOCS-12', '.fetch.json'), 'utf8')).tracker,
        'skribly'
      )
    } finally {
      box.cleanup()
    }
  })

  it('a bad token gives a readable error', async () => {
    const routes = { '/api/v1/me': () => new Response('{"message":"Unauthenticated."}', { status: 401 }) }
    await assert.rejects(skribly.whoami(creds, http(routes, [])), /Skribly Tracker: access denied \(HTTP 401\)/)
  })
})

describe('former skryba id and SKRYBA_TRACKER_* names keep working', () => {
  const only =
    (...names) =>
    (name) =>
      names.includes(name)
  const issue = () => fixture('skribly-issue.json')

  it('the id is an alias, not a second tracker', () => {
    assert.equal(canonicalTracker('skryba'), 'skribly')
    assert.equal(canonicalTracker('Skryba'), 'skribly')
    assert.equal(canonicalTracker('jira'), 'jira')
    assert.equal(canonicalTracker(undefined), undefined)
    assert.deepEqual(
      Object.keys(REGISTRY).sort(),
      [...TRACKERS].sort(),
      'doctor and tasks check must not list it twice'
    )
  })

  it('resolves from every place an id is read', () => {
    const skribly = { tracker: 'skribly', key: 'DOCS-12' }
    assert.deepEqual(resolveRef('DOCS-12', { tracker: 'skryba' }), skribly, '--tracker')
    assert.deepEqual(
      resolveRef('DOCS-12', { workflowTracker: 'skryba', configured: only('jira', 'skribly') }),
      skribly,
      'Tracker:'
    )
    assert.deepEqual(
      resolveRef('DOCS-12', { creds: { AGENT_SKILLS_TRACKER: 'skryba' }, configured: only('jira', 'skribly') }),
      skribly,
      'AGENT_SKILLS_TRACKER'
    )
    assert.deepEqual(
      resolveRef('DOCS-12', { creds: { AGENT_SKILLS_TRACKER: 'SKRYBA' }, configured: only('jira', 'skribly') }),
      skribly,
      'AGENT_SKILLS_TRACKER, upper case'
    )
    assert.throws(() => resolveRef('12', { workflowTracker: 'skryba' }), /does not identify a skribly issue/)
    assert.throws(
      () => resolveRef('12', { creds: { AGENT_SKILLS_TRACKER: 'skryba' } }),
      /does not identify a skribly issue/
    )
  })

  it('credentials: former names are a fallback, per variable, and the new name wins', () => {
    const box = sandbox()
    try {
      const file = path.join(box.dir, 'credentials.env')
      const load = (extra) => loadCredentials({ ...box.env, AGENT_SKILLS_CREDENTIALS: file, ...extra })

      writeFileSync(file, 'SKRYBA_TRACKER_URL=http://old.test\nSKRYBA_TRACKER_TOKEN=old-file\n')
      assert.equal(load().SKRIBLY_TRACKER_URL, 'http://old.test', 'from the credentials file')
      assert.equal(load().SKRIBLY_TRACKER_TOKEN, 'old-file')
      assert.equal(load({ SKRYBA_TRACKER_TOKEN: 'old-env' }).SKRIBLY_TRACKER_TOKEN, 'old-env', 'environment over file')
      assert.equal(REGISTRY.skribly.configured(load()), true)

      const mixed = load({ SKRIBLY_TRACKER_TOKEN: 'new-env' })
      assert.equal(mixed.SKRIBLY_TRACKER_TOKEN, 'new-env', 'the new name wins')
      assert.equal(mixed.SKRIBLY_TRACKER_URL, 'http://old.test', 'each variable falls back on its own')

      writeFileSync(file, 'SKRIBLY_TRACKER_URL=http://new.test\nSKRYBA_TRACKER_URL=http://old.test\n')
      assert.equal(load().SKRIBLY_TRACKER_URL, 'http://new.test')
      assert.equal(load({ SKRYBA_TRACKER_URL: 'http://old-env.test' }).SKRIBLY_TRACKER_URL, 'http://new.test')

      writeFileSync(file, 'SKRIBLY_TRACKER_URL=\nSKRYBA_TRACKER_URL=http://old.test\n')
      assert.equal(load().SKRIBLY_TRACKER_URL, 'http://old.test', 'an empty new value is not a value')
    } finally {
      box.cleanup()
    }
  })

  it('an existing setup runs end to end: old env vars, Tracker: skryba, --tracker skryba', async () => {
    const box = sandbox()
    try {
      initRepo(box.project, box.env)
      mkdirSync(path.join(box.project, '.tasks'), { recursive: true })
      writeFileSync(path.join(box.project, '.tasks', 'workflow.md'), '- Tracker: skryba\n')
      const env = {
        ...box.env,
        SKRYBA_TRACKER_URL: 'http://localhost:8100',
        SKRYBA_TRACKER_TOKEN: 'tok-old',
        JIRA_URL: 'https://jira.example.test',
        JIRA_EMAIL: 'a@example.test',
        JIRA_API_TOKEN: 'j'
      }
      const calls = []
      const out = []
      const exec = (args) =>
        run(args, {
          cwd: box.project,
          env,
          fetchImpl: fakeFetch(
            { 'GET /api/v1/issues/DOCS-12': issue(), 'GET /api/v1/issues?': fixture('skribly-issues.json') },
            calls
          ),
          print: (...a) => out.push(a.join(' '))
        })

      assert.equal(await exec(['fetch', 'DOCS-12']), 0, 'Tracker: skryba beats a configured Jira')
      assert.equal(calls[0].headers.Authorization, 'Bearer tok-old')
      assert.equal(
        JSON.parse(readFileSync(path.join(box.project, '.skribly', 'tasks', 'DOCS-12', '.fetch.json'), 'utf8')).tracker,
        'skribly'
      )

      out.length = 0
      assert.equal(await exec(['list', '--tracker', 'skryba', '--json']), 0)
      assert.ok(JSON.parse(out.join('\n')).every((i) => i.tracker === 'skribly'))
    } finally {
      box.cleanup()
    }
  })

  it('a task fetched before the rename keeps working from its stored .fetch.json', async () => {
    const box = sandbox()
    try {
      initRepo(box.project, box.env)
      const env = { ...box.env, SKRIBLY_TRACKER_URL: 'http://localhost:8100', SKRIBLY_TRACKER_TOKEN: 'tok-123' }
      const dir = path.join(box.project, '.tasks', 'DOCS-12')
      mkdirSync(dir, { recursive: true })
      const stored = {
        tracker: 'skryba',
        ref: { tracker: 'skryba', key: 'DOCS-12' },
        key: 'DOCS-12',
        title: 't',
        status: 's',
        commentIds: [],
        attachments: [],
        posted: []
      }
      writeFileSync(path.join(dir, '.fetch.json'), JSON.stringify(stored))
      writeFileSync(path.join(dir, 'COMMENT.md'), '## Done\n- fixed\n')
      const calls = []
      const routes = {
        'GET /api/v1/issues/DOCS-12': fixture('skribly-issue.json'),
        'POST /api/v1/issues/DOCS-12/comments': { data: { id: 9 } }
      }
      const exec = (args) => run(args, { cwd: box.project, env, fetchImpl: fakeFetch(routes, calls), print: () => {} })

      assert.equal(await exec(['comment-draft', 'DOCS-12', '--post', '--yes']), 0)
      assert.equal(calls.at(-1).method, 'POST')
      assert.equal(await exec(['attachments', 'DOCS-12']), 0)
      assert.equal(await exec(['fetch', 'DOCS-12']), 0)
      assert.equal(JSON.parse(readFileSync(path.join(dir, '.fetch.json'), 'utf8')).tracker, 'skribly')
    } finally {
      box.cleanup()
    }
  })
})

describe('tasks CLI (mocked tracker)', () => {
  it('fetch writes TASK.md, re-fetch prints only what changed, comments are posted only with --post --yes', async () => {
    const box = sandbox()
    try {
      initRepo(box.project, box.env)
      const env = { ...box.env, REDMINE_URL: 'https://redmine.example.test', REDMINE_API_KEY: 'test-key' }
      const issue = structuredClone(fixture('redmine-issue.json'))
      const calls = []
      const routes = {
        'GET /issues/482.json': () => issue,
        'PUT /issues/482.json': () => new Response(null, { status: 204 })
      }
      const out = []
      const print = (...a) => out.push(a.join(' '))
      const exec = (args) => run(args, { cwd: box.project, env, fetchImpl: fakeFetch(routes, calls), print })

      assert.equal(await exec(['fetch', '482']), 0)
      const taskFile = path.join(box.project, '.skribly', 'tasks', '482', 'TASK.md')
      assert.ok(existsSync(taskFile))
      assert.match(out.join('\n'), /Saved .*TASK\.md: 482 "Cart total/)
      assert.equal(calls[0].headers['X-Redmine-API-Key'], 'test-key')
      assert.match(readFileSync(path.join(box.project, '.git', 'info', 'exclude'), 'utf8'), /^\/\.skribly\/tasks\/$/m)
      assert.equal(git(['status', '--porcelain'], { cwd: box.project, env }), '', '.skribly/tasks/ stays out of git')

      out.length = 0
      assert.equal(await exec(['fetch', '482']), 0)
      assert.match(out.join('\n'), /No changes since/)

      issue.issue.journals.push({
        id: 1003,
        user: { name: 'Anna Nowak' },
        notes: 'Use the new price API instead.',
        created_on: '2026-10-28T10:00:00Z'
      })
      issue.issue.status.name = 'Feedback'
      out.length = 0
      await exec(['fetch', '#482'])
      const text = out.join('\n')
      assert.match(text, /Status: In Progress -> Feedback/)
      assert.match(text, /1 new comment\(s\)/)
      assert.match(text, /Use the new price API instead\./)
      assert.doesNotMatch(text, /Also happens on mobile/, 'old comments are not repeated')

      out.length = 0
      await exec(['comment-draft', '482'])
      const draft = path.join(box.project, '.skribly', 'tasks', '482', 'COMMENT.md')
      assert.ok(existsSync(draft))
      writeFileSync(draft, '<!-- note -->\n## Done\n- Discount applied for zero quantity\n')
      await exec(['comment-draft', '482', '--post'])
      assert.ok(!calls.some((c) => c.method === 'PUT'), 'preview does not post')
      await exec(['comment-draft', '482', '--post', '--yes'])
      const put = calls.find((c) => c.method === 'PUT')
      assert.deepEqual(JSON.parse(put.body), { issue: { notes: '## Done\n- Discount applied for zero quantity' } })
      await assert.rejects(exec(['comment-draft', '482', '--post', '--yes']), /already posted/)

      out.length = 0
      await exec(['list', '--local'])
      assert.match(out.join('\n'), /482\s+fetched/)
    } finally {
      box.cleanup()
    }
  })
})
