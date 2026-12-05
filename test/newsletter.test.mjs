/*
 * Tests of the newsletter skill scripts, with fixture feeds and a fake server on 127.0.0.1 (no outside network):
 * collect parses RSS, Atom and RDF feeds, keeps the window, applies match, skip, max and dateless, leaves out links
 * of earlier issues, fetches each feed once with the plain user agent and reports a feed that times out; the shipped
 * sources.json is valid; check-issue accepts the fixture issue and names each broken rule; save-draft writes nothing
 * without the server settings, refuses anything but a draft or a sending tool, and saves through a fake MCP server
 * without printing the token.
 */
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import path from 'node:path'
import { after, before, describe, it } from 'node:test'
import {
  collect,
  loadSources,
  normalizeLink,
  parseArgs,
  parseFeed,
  selectItems,
  USER_AGENT
} from '../skills/newsletter/scripts/collect.mjs'
import { checkIssue, forbiddenHits, parseFrontMatter } from '../skills/newsletter/scripts/check-issue.mjs'
import { endpoint, fitArguments, pickTool, readRpc, saveDraft } from '../skills/newsletter/scripts/save-draft.mjs'
import { REPO, sandbox } from './helpers.mjs'

const SKILL = path.join(REPO, 'skills', 'newsletter')
const FIX = path.join(REPO, 'test', 'fixtures', 'newsletter')
const ISSUES = path.join(FIX, 'issues')
const ISSUE = path.join(ISSUES, '0001-agents-get-hands')
const feed = (name) => readFileSync(path.join(FIX, name), 'utf8')
const NOW = new Date('2026-11-12T12:00:00Z')
const window = (days = 14) => ({
  since: new Date(NOW.getTime() - days * 86400000),
  now: NOW,
  used: new Set(),
  taken: new Set()
})

const listen = (handler) =>
  new Promise((resolve) => {
    const server = createServer(handler)
    server.listen(0, '127.0.0.1', () => resolve({ server, base: `http://127.0.0.1:${server.address().port}` }))
  })
const stop = (server) =>
  new Promise((resolve) => {
    server.closeAllConnections()
    server.close(() => resolve())
  })
const runAsync = (script, args, env) =>
  new Promise((resolve) => {
    const child = spawn(process.execPath, [path.join(SKILL, 'scripts', script), ...args], { env })
    let out = ''
    let err = ''
    child.stdout.on('data', (d) => (out += d))
    child.stderr.on('data', (d) => (err += d))
    child.on('close', (code) => resolve({ code, out, err }))
  })

describe('newsletter collect: parsing', () => {
  it('reads RSS items with CDATA, entities, guid links and dates', () => {
    const items = parseFeed(feed('rss.xml'))
    assert.equal(items.length, 5)
    assert.equal(items[0].title, 'Model X 2 & open weights')
    assert.match(items[0].link, /^https:\/\/lab\.example\.org\/news\/model-x-2\?utm_source=rss&utm_medium=feed$/)
    assert.equal(items[0].summary, 'Model X 2 ships with open weights under Apache 2.0.')
    assert.equal(items[2].link, 'https://lab.example.org/news/agents-read-docs')
    assert.match(items[2].summary, /code — a short note/)
  })

  it('reads Atom entries with the alternate link and the published date first', () => {
    const items = parseFeed(feed('atom.xml'))
    assert.equal(items.length, 3)
    assert.equal(items[0].link, 'https://github.com/example/agent/releases/tag/v2.3.0')
    assert.equal(items[0].summary, 'Features Plan mode')
    assert.equal(items[2].link, 'https://github.com/example/agent/releases/tag/v2.2.0')
    assert.equal(items[2].date, '2026-11-02T10:00:00Z')
    assert.equal(items[2].title, 'v2.2.0 — faster startup')
  })

  it('reads RSS 1.0 (RDF) items by rdf:about and dc:date', () => {
    const [item] = parseFeed(feed('rdf.xml'))
    assert.equal(item.link, 'https://papers.example.org/abs/2611.00001')
    assert.equal(item.date, '2026-11-10T00:00:00Z')
  })

  it('normalizes links for de-duplication', () => {
    assert.equal(
      normalizeLink('https://www.Lab.example.org/news/x/?utm_source=a&b=2&a=1#top'),
      'lab.example.org/news/x?a=1&b=2'
    )
    assert.equal(normalizeLink('mailto:someone@example.org'), null)
    assert.equal(normalizeLink('not a url'), null)
  })
})

describe('newsletter collect: selection', () => {
  it('keeps the window, newest first, and counts what it drops', () => {
    const r = selectItems({ id: 'lab', topic: 'models' }, parseFeed(feed('rss.xml')), window())
    assert.deepEqual(
      r.items.map((i) => i.date),
      ['2026-11-10', '2026-11-09', '2026-11-08', '2026-11-06']
    )
    assert.equal(r.old, 1)
    assert.equal(r.items[0].source, 'lab')
    assert.equal(r.items[0].topic, 'models')
  })

  it('applies match, skip and max', () => {
    const atom = parseFeed(feed('atom.xml'))
    const skipped = selectItems({ id: 'agent', topic: 'agents', skip: '-rc\\d' }, atom, window())
    assert.deepEqual(
      skipped.items.map((i) => i.title),
      ['v2.3.0', 'v2.2.0 — faster startup']
    )
    const capped = selectItems({ id: 'agent', topic: 'agents', max: 1 }, atom, window())
    assert.equal(capped.items.length, 1)
    const matched = selectItems(
      { id: 'lab', topic: 'models', match: 'open weights' },
      parseFeed(feed('rss.xml')),
      window()
    )
    assert.deepEqual(
      matched.items.map((i) => i.title),
      ['Model X 2 & open weights']
    )
  })

  it('drops undated items unless the feed is dateless, then gives them with date null', () => {
    const entries = parseFeed(feed('nodates.xml'))
    assert.equal(selectItems({ id: 'dev', topic: 'tools' }, entries, window()).undated, 2)
    const kept = selectItems({ id: 'dev', topic: 'tools', dateless: true, max: 1 }, entries, window())
    assert.equal(kept.items.length, 1)
    assert.equal(kept.items[0].date, null)
  })

  it('validates the feed list and the arguments', () => {
    const box = sandbox()
    const file = path.join(box.dir, 'sources.json')
    writeFileSync(
      file,
      JSON.stringify({
        feeds: [
          { id: 'a', name: 'A', url: 'ftp://x', topic: 'gossip' },
          { id: 'a', name: 'A', url: 'https://x.example.org', topic: 'models', match: '(' }
        ]
      })
    )
    assert.throws(
      () => loadSources(file),
      (err) => {
        assert.match(err.message, /url must be http or https/)
        assert.match(err.message, /topic must be one of/)
        assert.match(err.message, /id used twice/)
        assert.match(err.message, /match is not a valid regular expression/)
        return true
      }
    )
    assert.throws(() => parseArgs(['--days', '0']), /--days must be 1 to 90/)
    assert.throws(() => parseArgs(['--topic', 'gossip']), /unknown topic gossip/)
    assert.throws(() => parseArgs(['--issues']), /--issues needs a value/)
  })

  it('ships a valid sources.json of https feeds and pages, with the policy and Skribly topics covered', () => {
    const { feeds, pages } = loadSources(path.join(SKILL, 'sources.json'))
    assert.ok(feeds.length >= 15)
    for (const f of [...feeds, ...pages]) assert.match(f.url, /^https:\/\//, f.id)
    const topics = new Set([...feeds, ...pages].map((f) => f.topic))
    for (const t of ['models', 'agents', 'tools', 'research', 'policy', 'open-source', 'skribly'])
      assert.ok(topics.has(t), t)
  })
})

describe('newsletter collect: fetching', () => {
  let server
  let base
  const hits = []
  before(async () => {
    ;({ server, base } = await listen((req, res) => {
      hits.push({ url: req.url, agent: req.headers['user-agent'] })
      if (req.url === '/slow.xml') return
      if (req.url === '/missing.xml') {
        res.writeHead(404)
        return res.end('not here')
      }
      if (req.url === '/page.html') {
        res.writeHead(200, { 'content-type': 'text/html' })
        return res.end('<html><body>hello</body></html>')
      }
      res.writeHead(200, { 'content-type': 'application/xml' })
      res.end(feed(req.url.slice(1)))
    }))
  })
  after(() => stop(server))

  const sources = (box, feeds) => {
    const file = path.join(box.dir, 'sources.json')
    writeFileSync(
      file,
      JSON.stringify({
        feeds,
        pages: [{ id: 'by-hand', name: 'By hand', url: 'https://page.example.org', topic: 'models' }]
      })
    )
    return file
  }

  it('fetches each feed once with the plain user agent, leaves out earlier links and reports failures', async () => {
    const box = sandbox()
    hits.length = 0
    const file = sources(box, [
      { id: 'lab', name: 'Lab', url: `${base}/rss.xml`, topic: 'models' },
      { id: 'agent', name: 'Agent', url: `${base}/atom.xml`, topic: 'agents', skip: '-rc\\d' },
      { id: 'slow', name: 'Slow', url: `${base}/slow.xml`, topic: 'tools' },
      { id: 'gone', name: 'Gone', url: `${base}/missing.xml`, topic: 'tools' },
      { id: 'html', name: 'Html', url: `${base}/page.html`, topic: 'tools' }
    ])
    const opts = { ...parseArgs(['--sources', file, '--issues', ISSUES, '--timeout', '300']), now: NOW }
    const r = await collect(opts)
    assert.equal(hits.length, 5)
    assert.deepEqual(new Set(hits.map((h) => h.agent)), new Set([USER_AGENT]))
    assert.doesNotMatch(USER_AGENT, /@|\/Users\/|\/home\//)
    assert.equal(r.counts.seenInEarlierIssues, 3)
    assert.ok(!r.items.some((i) => i.link.includes('old-favourite')))
    assert.ok(!r.items.some((i) => i.link.includes('model-x-2')), 'issue 1 already used it')
    assert.ok(!r.items.some((i) => i.link.includes('releases/tag/v2.3.0')), 'issue 1 already used it')
    assert.deepEqual(
      r.items.map((i) => i.source + ':' + i.date),
      ['lab:2026-11-09', 'lab:2026-11-06', 'agent:2026-11-02']
    )
    assert.deepEqual(
      r.failed.map((f) => [f.source, f.error]),
      [
        ['slow', 'timeout after 300 ms'],
        ['gone', 'HTTP 404'],
        ['html', 'not an RSS or Atom feed']
      ]
    )
    assert.deepEqual(r.visit, [{ id: 'by-hand', name: 'By hand', url: 'https://page.example.org', topic: 'models' }])
    assert.equal(r.since, '2026-10-29')
  })

  it('prints JSON from the command line and exits 1 when every feed fails', async () => {
    const box = sandbox()
    const ok = sources(box, [{ id: 'rdf', name: 'Papers', url: `${base}/rdf.xml`, topic: 'research' }])
    const good = await runAsync('collect.mjs', ['--sources', ok, '--now', '2026-11-12'], box.env)
    assert.equal(good.code, 0, good.err)
    assert.equal(JSON.parse(good.out).items[0].link, 'https://papers.example.org/abs/2611.00001')
    const bad = sources(box, [{ id: 'gone', name: 'Gone', url: `${base}/missing.xml`, topic: 'tools' }])
    const failed = await runAsync('collect.mjs', ['--sources', bad], box.env)
    assert.equal(failed.code, 1)
    const usage = await runAsync('collect.mjs', ['--only', 'nope', '--sources', bad], box.env)
    assert.equal(usage.code, 2)
    assert.match(usage.err, /unknown feed id nope/)
  })
})

const copyIssue = (box, name = '0001-agents-get-hands') => {
  const dir = path.join(box.dir, 'issues', name)
  mkdirSync(path.dirname(dir), { recursive: true })
  cpSync(ISSUE, dir, { recursive: true })
  return dir
}
const edit = (dir, lang, from, to) => {
  const file = path.join(dir, `${lang}.md`)
  const text = readFileSync(file, 'utf8')
  assert.ok(text.includes(from), `${lang}.md holds ${from}`)
  writeFileSync(file, text.replace(from, to))
}
const runSync = (script, args, env) => {
  const r = spawnSync(process.execPath, [path.join(SKILL, 'scripts', script), ...args], { encoding: 'utf8', env })
  return { code: r.status, out: r.stdout, err: r.stderr }
}

describe('newsletter check-issue', () => {
  it('accepts the fixture issue', () => {
    const box = sandbox()
    const r = runSync('check-issue.mjs', [ISSUE], box.env)
    assert.equal(r.code, 0, r.out)
    assert.match(r.out, /ok 0001-agents-get-hands: 5 items in each language, status draft/)
  })

  it('reads the front matter with comments, quotes and lists', () => {
    const { data } = parseFrontMatter(readFileSync(path.join(ISSUE, 'en.md'), 'utf8'))
    assert.deepEqual(data.topics, ['agents', 'models', 'tools', 'skribly'])
    assert.equal(data.title, 'Agents learn to read the docs')
    assert.equal(data.number, '1')
  })

  const cases = [
    [
      'a missing source line',
      (d) => edit(d, 'en', 'Source: [Example Lab](https://lab.example.org/news/model-x-2)', ''),
      /en\.md:\d+ "Model X 2 comes with open weights": no "Source: \[name\]\(url\)" line/
    ],
    [
      'a malformed source line',
      (d) => edit(d, 'pl', 'Źródło: [skribly.pl](https://skribly.pl)', 'Źródło: skribly.pl'),
      /source line must be "Źródło: \[name\]\(https:\/\/\.\.\.\)"/
    ],
    [
      'a source that is not http',
      (d) => (
        edit(d, 'en', '(https://skribly.pl)', '(javascript:alert(1))'),
        edit(d, 'pl', '(https://skribly.pl)', '(javascript:alert(1))')
      ),
      /source link must be http or https/
    ],
    [
      'different sources in the two languages',
      (d) => edit(d, 'pl', 'https://skribly.pl', 'https://docs.skribly.pl'),
      /the sources differ/
    ],
    [
      'a different item count',
      (d) => edit(d, 'pl', '### Stary znajomy', 'Stary znajomy'),
      /item count differs: pl 4, en 5/
    ],
    [
      'a long title',
      (d) => edit(d, 'en', 'title: "Agents learn to read the docs"', `title: "${'x'.repeat(70)}"`),
      /title has 70 characters \(must be under 70\)/
    ],
    ['an unknown topic', (d) => edit(d, 'en', 'topics: [agents,', 'topics: [gossip, agents,'), /unknown topics gossip/],
    [
      'a bad status',
      (d) => edit(d, 'en', 'status: draft', 'status: ready'),
      /status must be one of draft, approved, sent/
    ],
    [
      'a status that differs',
      (d) => edit(d, 'pl', 'status: draft', 'status: approved'),
      /status differs: pl "approved", en "draft"/
    ],
    ['a bad date', (d) => edit(d, 'en', 'date: 2026-11-12', 'date: 2026-02-30'), /date must be an ISO date/],
    ['a missing field', (d) => edit(d, 'pl', 'lead: "Agenci', 'leed: "Agenci'), /pl\.md: lead missing/],
    [
      'sections out of order',
      (d) => edit(d, 'en', '## From Skribly', '## Skribly news'),
      /sections after the lead story must be "In brief", "From Skribly", "One thing to try"/
    ],
    [
      'a price',
      (d) => edit(d, 'pl', 'Działa na laptopie.', 'Kosztuje 49 zł miesięcznie.'),
      /pl\.md:\d+: a price: "49 zł"/
    ],
    ['an offer', (d) => edit(d, 'en', 'It runs on a laptop.', 'Start a free trial today.'), /an offer: "free trial"/],
    ['an employer', (d) => edit(d, 'en', 'It runs on a laptop.', 'My employer uses it.'), /clients or an employer/],
    [
      'a conformance claim',
      (d) => edit(d, 'en', 'It runs on a laptop.', 'The site is WCAG 2.2 AA compliant.'),
      /a conformance claim/
    ]
  ]
  it('accepts several sources on one line and a language version of the same page', () => {
    const box = sandbox()
    const dir = copyIssue(box)
    edit(
      dir,
      'en',
      'Source: [skribly.pl](https://skribly.pl)',
      'Source: [skribly.pl](https://skribly.pl/), [docs](https://docs.skribly.pl/)'
    )
    edit(
      dir,
      'pl',
      'Źródło: [skribly.pl](https://skribly.pl)',
      'Źródło: [skribly.pl](https://skribly.pl/pl/), [dokumentacja](https://docs.skribly.pl/pl/)'
    )
    const r = runSync('check-issue.mjs', [dir], box.env)
    assert.equal(r.code, 0, r.out)
  })

  for (const [name, change, message] of cases) {
    it(`names ${name}`, () => {
      const box = sandbox()
      const dir = copyIssue(box)
      change(dir)
      const r = runSync('check-issue.mjs', [dir], box.env)
      assert.equal(r.code, 1, r.out)
      assert.match(r.out, message)
    })
  }

  it('checks the folder name and the files', () => {
    const box = sandbox()
    const dir = copyIssue(box, '1-Agents')
    const r = checkIssue(dir)
    assert.ok(r.errors.some((e) => /folder name "1-Agents"/.test(e)))
    const empty = path.join(box.dir, 'issues', '0002-empty')
    mkdirSync(empty)
    assert.deepEqual(checkIssue(empty).errors, ['pl.md missing', 'en.md missing'])
  })

  it('reads a deny file and does not flag words inside links or longer words', () => {
    const box = sandbox()
    const dir = copyIssue(box)
    const deny = path.join(box.dir, 'deny.txt')
    writeFileSync(deny, '# names that must never appear\nRunner\n')
    const r = runSync('check-issue.mjs', [dir, '--deny', deny], box.env)
    assert.equal(r.code, 1)
    assert.match(r.out, /the denied word "Runner"/)
    assert.deepEqual(
      forbiddenHits('See [the runners](https://runner.example.org/docs) and 2026 Europe.', ['runner']),
      []
    )
    assert.equal(runSync('check-issue.mjs', [], box.env).code, 2)
  })
})

describe('newsletter save-draft', () => {
  const TOKEN = ['test', 'token', String(Date.now())].join('-')
  const env = (extra = {}) => {
    const e = { ...process.env, ...extra }
    for (const k of ['NEWSLETTER_API', 'NEWSLETTER_TOKEN', 'NEWSLETTER_DRAFT_TOOL']) if (!(k in extra)) delete e[k]
    return e
  }

  it('writes nothing without the server settings and refuses a status other than draft', () => {
    const box = sandbox()
    const dir = copyIssue(box)
    const files = runSync('save-draft.mjs', [dir], env(box.env))
    assert.equal(files.code, 0)
    assert.match(files.out, /files only: 0001-agents-get-hands is the draft/)
    edit(dir, 'en', 'status: draft', 'status: approved')
    edit(dir, 'pl', 'status: draft', 'status: approved')
    const approved = runSync('save-draft.mjs', [dir], env(box.env))
    assert.equal(approved.code, 1)
    assert.match(approved.err, /refused: status is "approved"/)
    edit(dir, 'en', 'status: approved', 'status: draft')
    const broken = runSync('save-draft.mjs', [dir], env(box.env))
    assert.equal(broken.code, 1)
    assert.match(broken.err, /refused: the issue has errors/)
  })

  it('accepts only https, or http on localhost, and adds /mcp', () => {
    assert.equal(endpoint('https://newsletter-api.example.org'), 'https://newsletter-api.example.org/mcp')
    assert.equal(endpoint('https://example.org/api/mcp'), 'https://example.org/api/mcp')
    assert.equal(endpoint('http://127.0.0.1:8080/'), 'http://127.0.0.1:8080/mcp')
    assert.throws(() => endpoint('http://example.org'), /must be https/)
    assert.throws(() => endpoint('https://user:pw@example.org'), /user name or password/)
  })

  it('picks only a draft tool and fits the arguments to its schema', () => {
    const tools = [{ name: 'list_issues' }, { name: 'save_draft_issue' }, { name: 'send_issue' }]
    assert.equal(pickTool(tools).name, 'save_draft_issue')
    assert.throws(() => pickTool(tools, 'send_issue'), /refusing tool "send_issue"/)
    assert.throws(() => pickTool([{ name: 'send_draft' }]), /no draft tools/)
    const schema = { type: 'object', properties: { number: {}, pl: {}, en: {} }, required: ['number', 'pl', 'en'] }
    assert.deepEqual(fitArguments({ number: 3, pl: 'a', en: 'b', slug: 's' }, schema), {
      args: { number: 3, pl: 'a', en: 'b' },
      missing: []
    })
    assert.deepEqual(fitArguments({ number: 3 }, { properties: { body: {} }, required: ['body'] }).missing, ['body'])
    assert.deepEqual(
      readRpc('event: message\ndata: {"jsonrpc":"2.0","id":2,"result":{"ok":true}}\n\n', 'text/event-stream', 2),
      {
        jsonrpc: '2.0',
        id: 2,
        result: { ok: true }
      }
    )
  })

  describe('with a fake MCP server', () => {
    let server
    let base
    let calls = []
    let mode = 'json'
    let tools = []
    before(async () => {
      ;({ server, base } = await listen((req, res) => {
        let body = ''
        req.on('data', (d) => (body += d))
        req.on('end', () => {
          const msg = JSON.parse(body)
          calls.push({ msg, auth: req.headers.authorization, session: req.headers['mcp-session-id'], path: req.url })
          if (!('id' in msg)) {
            res.writeHead(202)
            return res.end()
          }
          let result
          if (msg.method === 'initialize') result = { protocolVersion: '2025-06-18', capabilities: { tools: {} } }
          else if (msg.method === 'tools/list') result = { tools }
          else if (msg.method === 'tools/call')
            result =
              msg.params.arguments.number === 99
                ? { isError: true, content: [{ type: 'text', text: 'issue 99 is locked' }] }
                : { content: [{ type: 'text', text: `draft ${msg.params.arguments.number} saved` }] }
          const answer = JSON.stringify({ jsonrpc: '2.0', id: msg.id, result })
          if (mode === 'sse') {
            res.writeHead(200, { 'content-type': 'text/event-stream', 'mcp-session-id': 'session-1' })
            return res.end(`event: message\ndata: ${answer}\n\n`)
          }
          res.writeHead(200, { 'content-type': 'application/json', 'mcp-session-id': 'session-1' })
          res.end(answer)
        })
      }))
    })
    after(() => stop(server))

    const draftTool = {
      name: 'save_draft_issue',
      inputSchema: {
        type: 'object',
        properties: { number: {}, slug: {}, pl: {}, en: {} },
        required: ['number', 'pl', 'en']
      }
    }

    for (const m of ['json', 'sse']) {
      it(`saves the draft through the draft tool (${m} answers) and never prints the token`, async () => {
        const box = sandbox()
        const dir = copyIssue(box)
        calls = []
        mode = m
        tools = [{ name: 'issue_status' }, draftTool, { name: 'send_issue' }]
        const r = await saveDraft({ dir, timeout: 2000 }, { NEWSLETTER_API: base, NEWSLETTER_TOKEN: TOKEN })
        assert.equal(r.code, 0, r.lines.join('\n'))
        assert.match(r.lines[0], /saved 0001-agents-get-hands as a draft with save_draft_issue: draft 1 saved/)
        assert.deepEqual(
          calls.map((c) => c.msg.method),
          ['initialize', 'notifications/initialized', 'tools/list', 'tools/call']
        )
        assert.ok(calls.every((c) => c.auth === `Bearer ${TOKEN}` && c.path === '/mcp'))
        assert.equal(calls[0].session, undefined)
        assert.ok(calls.slice(1).every((c) => c.session === 'session-1'))
        const args = calls[3].msg.params.arguments
        assert.deepEqual(Object.keys(args).sort(), ['en', 'number', 'pl', 'slug'])
        assert.equal(args.slug, 'agents-get-hands')
        assert.equal(args.pl, readFileSync(path.join(dir, 'pl.md'), 'utf8'))
        assert.ok(!r.lines.join('\n').includes(TOKEN))
      })
    }

    it('refuses a server whose only tool sends, and reports a tool error', async () => {
      const box = sandbox()
      const dir = copyIssue(box)
      mode = 'json'
      tools = [{ name: 'send_issue' }]
      const none = await saveDraft({ dir, timeout: 2000 }, { NEWSLETTER_API: base, NEWSLETTER_TOKEN: TOKEN })
      assert.equal(none.code, 1)
      assert.match(none.lines[0], /no draft tools on the server \(send_issue\)/)
      tools = [draftTool]
      edit(dir, 'en', 'number: 1', 'number: 99')
      edit(dir, 'pl', 'number: 1', 'number: 99')
      const folder = path.join(box.dir, 'issues', '0099-agents-get-hands')
      cpSync(dir, folder, { recursive: true })
      const locked = await saveDraft({ dir: folder, timeout: 2000 }, { NEWSLETTER_API: base, NEWSLETTER_TOKEN: TOKEN })
      assert.equal(locked.code, 1)
      assert.match(locked.lines[0], /did not save 0099-agents-get-hands: issue 99 is locked/)
    })

    it('runs from the command line with the settings from the environment', async () => {
      const box = sandbox()
      const dir = copyIssue(box)
      mode = 'json'
      tools = [draftTool]
      const r = await runAsync(
        'save-draft.mjs',
        [dir],
        env({ ...box.env, NEWSLETTER_API: base, NEWSLETTER_TOKEN: TOKEN })
      )
      assert.equal(r.code, 0, r.err)
      assert.match(r.out, /saved 0001-agents-get-hands as a draft/)
      assert.ok(!(r.out + r.err).includes(TOKEN))
      const dry = await runAsync(
        'save-draft.mjs',
        [dir, '--dry-run'],
        env({ ...box.env, NEWSLETTER_API: base, NEWSLETTER_TOKEN: TOKEN })
      )
      assert.match(
        dry.out,
        /dry run: would save 0001-agents-get-hands \(5 items\) as a draft at http:\/\/127\.0\.0\.1:\d+\/mcp/
      )
    })
  })
})
