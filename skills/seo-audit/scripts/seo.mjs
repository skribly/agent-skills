#!/usr/bin/env node
/*
 * Technical SEO check of one or more URLs: head tags, headings, images, JSON-LD, links, robots.txt, sitemap.
 * Usage: node seo.mjs <url> [more urls] [--no-robots] [--json]
 */

import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const UA = 'Mozilla/5.0 (compatible; agent-skills-seo/1.0)';

const decode = (s) => String(s ?? '').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ');
const text = (html) => decode(html.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();

export function attrs(tag) {
  const out = {};
  for (const m of tag.matchAll(/([a-zA-Z_:][-\w:.]*)\s*(?:=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g)) {
    out[m[1].toLowerCase()] = decode(m[2] ?? m[3] ?? m[4] ?? '');
  }
  return out;
}

const tags = (html, name) => [...html.matchAll(new RegExp(`<${name}\\b([^>]*)>`, 'gi'))].map((m) => attrs(m[1]));

export function analyseHtml(html, pageUrl) {
  const checks = [];
  const add = (level, item, message) => checks.push({ level, item, message });
  const head = (html.match(/<head\b[^>]*>([\s\S]*?)<\/head>/i) || [undefined, html])[1];
  const url = new URL(pageUrl);

  const lang = attrs((html.match(/<html\b([^>]*)>/i) || [undefined, ''])[1]).lang;
  if (lang) add('PASS', 'lang', lang); else add('WARN', 'lang', '<html> has no lang attribute');

  const titles = [...head.matchAll(/<title\b[^>]*>([\s\S]*?)<\/title>/gi)].map((m) => decode(m[1]).replace(/\s+/g, ' ').trim());
  if (!titles.length || !titles[0]) add('FAIL', 'title', 'missing');
  else {
    const t = titles[0];
    if (titles.length > 1) add('WARN', 'title', `${titles.length} <title> tags`);
    add(t.length < 30 || t.length > 60 ? 'WARN' : 'PASS', 'title', `${t.length} chars: "${t.slice(0, 80)}"`);
  }

  const metas = tags(head, 'meta');
  const meta = (key) => metas.find((m) => (m.name || '').toLowerCase() === key || (m.property || '').toLowerCase() === key)?.content;
  const description = meta('description');
  if (!description) add('FAIL', 'description', 'missing meta description');
  else add(description.length < 70 || description.length > 160 ? 'WARN' : 'PASS', 'description', `${description.length} chars`);

  const robots = (meta('robots') || '').toLowerCase();
  if (/noindex/.test(robots)) add('FAIL', 'robots', `meta robots "${robots}" (fine on staging, blocker on production)`);
  else if (/nofollow/.test(robots)) add('WARN', 'robots', `meta robots "${robots}"`);
  else add('PASS', 'robots', robots || 'not set (index, follow)');

  if (!metas.some((m) => (m.name || '').toLowerCase() === 'viewport')) add('WARN', 'viewport', 'no viewport meta');
  else if (/user-scalable\s*=\s*no|maximum-scale\s*=\s*1(\.0)?\b/i.test(meta('viewport') || '')) add('WARN', 'viewport', 'zoom disabled (also an accessibility failure)');

  const links = tags(head, 'link');
  const canonicals = links.filter((l) => (l.rel || '').toLowerCase().split(/\s+/).includes('canonical'));
  if (!canonicals.length) add('WARN', 'canonical', 'missing');
  else {
    const href = canonicals[0].href || '';
    let abs;
    try { abs = new URL(href, url); } catch { abs = null; }
    if (canonicals.length > 1) add('FAIL', 'canonical', `${canonicals.length} canonical tags`);
    if (!/^https?:\/\//i.test(href)) add('WARN', 'canonical', `relative URL "${href}"`);
    else if (abs && abs.host !== url.host) add('WARN', 'canonical', `points to another host: ${href}`);
    else if (abs && abs.href.replace(/\/$/, '') !== url.href.replace(/[?#].*$/, '').replace(/\/$/, '')) add('WARN', 'canonical', `not self-referencing: ${href}`);
    else add('PASS', 'canonical', href);
  }

  const alternates = links.filter((l) => (l.rel || '').toLowerCase() === 'alternate' && l.hreflang);
  if (alternates.length) {
    const langs = alternates.map((a) => a.hreflang.toLowerCase());
    add(langs.includes('x-default') ? 'PASS' : 'WARN', 'hreflang', `${langs.join(', ')}${langs.includes('x-default') ? '' : ' (no x-default)'}`);
  }

  const og = ['og:title', 'og:description', 'og:image', 'og:url'].filter((k) => !meta(k));
  add(og.length ? 'WARN' : 'PASS', 'open-graph', og.length ? `missing ${og.join(', ')}` : 'complete');
  if (meta('og:image') && !/^https?:\/\//.test(meta('og:image'))) add('WARN', 'open-graph', 'og:image is not an absolute URL');
  if (!meta('twitter:card')) add('WARN', 'twitter', 'no twitter:card');

  const headings = [...html.matchAll(/<h([1-6])\b[^>]*>([\s\S]*?)<\/h\1>/gi)].map((m) => ({ level: Number(m[1]), text: text(m[2]).slice(0, 60) }));
  const h1 = headings.filter((h) => h.level === 1);
  if (h1.length !== 1) add(h1.length ? 'WARN' : 'FAIL', 'h1', `${h1.length} H1${h1.length ? `: ${h1.map((h) => `"${h.text}"`).join(', ')}` : ''}`);
  else add('PASS', 'h1', `"${h1[0].text}"`);
  const skips = [];
  headings.forEach((h, i) => { if (i && h.level > headings[i - 1].level + 1) skips.push(`H${headings[i - 1].level}->H${h.level} ("${h.text}")`); });
  if (skips.length) add('WARN', 'headings', `level skips: ${skips.slice(0, 4).join('; ')}`);

  const images = tags(html, 'img');
  const noAlt = images.filter((img) => img.alt === undefined);
  const noSize = images.filter((img) => !img.width || !img.height);
  if (images.length) {
    add(noAlt.length ? 'WARN' : 'PASS', 'img-alt', `${noAlt.length}/${images.length} without alt${noAlt.length ? `: ${noAlt.slice(0, 3).map((i) => (i.src || '').slice(-50)).join(', ')}` : ''}`);
    if (noSize.length) add('WARN', 'img-size', `${noSize.length}/${images.length} without width/height (layout shift risk)`);
    const lazy = images.filter((img) => img.loading === 'lazy').length;
    if (images.length > 3 && !lazy) add('WARN', 'img-lazy', 'no loading="lazy" on any image');
    if (images[0]?.loading === 'lazy') add('WARN', 'img-lazy', 'first image is lazy-loaded (bad if it is the LCP image)');
  }

  const jsonLd = [...html.matchAll(/<script\b[^>]*type\s*=\s*["']?application\/ld\+json["']?[^>]*>([\s\S]*?)<\/script>/gi)].map((m) => m[1]);
  if (!jsonLd.length) add('WARN', 'structured-data', 'no JSON-LD');
  jsonLd.forEach((block, i) => {
    try {
      const data = JSON.parse(block);
      const items = Array.isArray(data) ? data : data['@graph'] || [data];
      const types = items.map((d) => d['@type']).flat().filter(Boolean);
      add('PASS', 'structured-data', `block ${i + 1}: ${types.join(', ') || 'no @type'}`);
    } catch (error) {
      add('FAIL', 'structured-data', `block ${i + 1} is not valid JSON (${error.message.slice(0, 60)})`);
    }
  });

  const anchors = tags(html, 'a');
  let internal = 0;
  let external = 0;
  let nofollow = 0;
  let empty = 0;
  for (const a of anchors) {
    if (!a.href || a.href === '#' || /^javascript:/i.test(a.href)) { empty++; continue; }
    try { if (new URL(a.href, url).host === url.host) internal++; else external++; } catch { empty++; }
    if (/nofollow/i.test(a.rel || '')) nofollow++;
  }
  add(empty ? 'WARN' : 'PASS', 'links', `${internal} internal, ${external} external, ${nofollow} nofollow${empty ? `, ${empty} without a real href` : ''}`);

  const headScripts = [...head.matchAll(/<script\b([^>]*)>/gi)].map((m) => attrs(m[1])).filter((s) => s.src && s.async === undefined && s.defer === undefined && s.type !== 'module');
  if (headScripts.length) add('WARN', 'render-blocking', `${headScripts.length} blocking script(s) in <head>: ${headScripts.slice(0, 3).map((s) => s.src.split('/').pop()).join(', ')}`);
  const stylesheets = links.filter((l) => (l.rel || '').toLowerCase() === 'stylesheet').length;
  if (stylesheets > 4) add('WARN', 'render-blocking', `${stylesheets} stylesheets in <head>`);
  const kb = Math.round(Buffer.byteLength(html) / 1024);
  add(kb > 500 ? 'WARN' : 'PASS', 'html-size', `${kb} KB`);
  if (text(html).length < 200) add('WARN', 'content', 'very little text in the HTML: client-side rendering? check what crawlers get');
  return checks;
}

export function robotsVerdict(robotsTxt, pathname, agent = '*') {
  const groups = [];
  let current = null;
  for (const raw of robotsTxt.split(/\r?\n/)) {
    const line = raw.replace(/#.*/, '').trim();
    const m = line.match(/^([A-Za-z-]+)\s*:\s*(.*)$/);
    if (!m) continue;
    const key = m[1].toLowerCase();
    if (key === 'user-agent') {
      if (!current || current.rules.length) groups.push((current = { agents: [], rules: [] }));
      current.agents.push(m[2].toLowerCase());
    } else if ((key === 'allow' || key === 'disallow') && current) {
      current.rules.push({ allow: key === 'allow', path: m[2] });
    }
  }
  const group = groups.find((g) => g.agents.includes(agent.toLowerCase())) || groups.find((g) => g.agents.includes('*'));
  const sitemaps = [...robotsTxt.matchAll(/^\s*sitemap\s*:\s*(\S+)/gim)].map((m) => m[1]);
  if (!group) return { allowed: true, rule: null, sitemaps };
  const toRe = (p) => new RegExp(`^${p.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\\\$$/, '$')}`);
  let best = null;
  for (const rule of group.rules) {
    if (!rule.path) continue;
    if (toRe(rule.path).test(pathname) && (!best || rule.path.length > best.path.length || (rule.path.length === best.path.length && rule.allow))) best = rule;
  }
  return { allowed: !best || best.allow, rule: best ? `${best.allow ? 'Allow' : 'Disallow'}: ${best.path}` : null, sitemaps };
}

async function get(url, { redirect = 'manual' } = {}) {
  const started = Date.now();
  const response = await fetch(url, { redirect, headers: { 'User-Agent': UA, Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8' }, signal: AbortSignal.timeout(30_000) });
  return { response, ms: Date.now() - started };
}

async function auditUrl(input, { robots = true } = {}) {
  const checks = [];
  const add = (level, item, message) => checks.push({ level, item, message });
  let url = input;
  const chain = [];
  let res;
  let ms = 0;
  for (let hop = 0; hop < 6; hop++) {
    ({ response: res, ms } = await get(url));
    if (res.status >= 300 && res.status < 400 && res.headers.get('location')) {
      chain.push(`${res.status} ${url}`);
      url = new URL(res.headers.get('location'), url).href;
      continue;
    }
    break;
  }
  if (chain.length) add(chain.length > 1 ? 'WARN' : 'PASS', 'redirects', `${chain.join(' -> ')} -> ${url}`);
  add(res.status === 200 ? 'PASS' : 'FAIL', 'status', `HTTP ${res.status} in ${ms} ms`);
  const xRobots = res.headers.get('x-robots-tag');
  if (xRobots && /noindex/i.test(xRobots)) add('FAIL', 'x-robots-tag', xRobots);
  const type = res.headers.get('content-type') || '';
  if (!/html/i.test(type)) {
    add('FAIL', 'content-type', type || 'missing');
    return { url, checks };
  }
  checks.push(...analyseHtml(await res.text(), url));

  if (robots) {
    const origin = new URL(url).origin;
    let sitemapUrls = [];
    try {
      const { response } = await get(`${origin}/robots.txt`, { redirect: 'follow' });
      if (response.ok) {
        const verdict = robotsVerdict(await response.text(), new URL(url).pathname);
        add(verdict.allowed ? 'PASS' : 'FAIL', 'robots.txt', verdict.allowed ? `allows ${new URL(url).pathname}${verdict.rule ? ` (${verdict.rule})` : ''}` : `blocks ${new URL(url).pathname} (${verdict.rule})`);
        sitemapUrls = verdict.sitemaps;
        if (!sitemapUrls.length) add('WARN', 'robots.txt', 'no Sitemap: line');
      } else {
        add('WARN', 'robots.txt', `HTTP ${response.status}`);
      }
    } catch (error) {
      add('WARN', 'robots.txt', `unreachable (${error.message})`);
    }
    const sitemapUrl = sitemapUrls[0] || `${origin}/sitemap.xml`;
    try {
      const { response } = await get(sitemapUrl, { redirect: 'follow' });
      if (!response.ok) add('WARN', 'sitemap', `${sitemapUrl}: HTTP ${response.status}`);
      else {
        const xml = await response.text();
        const locs = [...xml.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/gi)].map((m) => decode(m[1]));
        if (/<sitemapindex/i.test(xml)) add('PASS', 'sitemap', `${sitemapUrl}: index of ${locs.length} sitemaps`);
        else {
          const listed = locs.some((l) => l.replace(/\/$/, '') === url.replace(/[?#].*$/, '').replace(/\/$/, ''));
          add(listed ? 'PASS' : 'WARN', 'sitemap', `${sitemapUrl}: ${locs.length} URLs; this page ${listed ? 'listed' : 'not listed'}`);
        }
      }
    } catch (error) {
      add('WARN', 'sitemap', `unreachable (${error.message})`);
    }
  }
  return { url, checks };
}

async function main(argv) {
  const urls = argv.filter((a) => !a.startsWith('--'));
  if (!urls.length) {
    console.error('usage: node seo.mjs <url> [more urls] [--no-robots] [--json]');
    process.exit(2);
  }
  const results = [];
  for (const url of urls) {
    try {
      results.push(await auditUrl(url, { robots: !argv.includes('--no-robots') }));
    } catch (error) {
      results.push({ url, checks: [{ level: 'FAIL', item: 'fetch', message: error.cause?.code || error.message }] });
    }
  }
  if (results.some((r) => r.checks.some((c) => c.item === 'fetch' && c.level === 'FAIL'))) process.exitCode = 1;
  if (argv.includes('--json')) {
    console.log(JSON.stringify(results, null, 2));
    return;
  }
  const order = { FAIL: 0, WARN: 1, PASS: 2 };
  for (const r of results) {
    const counts = r.checks.reduce((acc, c) => ({ ...acc, [c.level]: (acc[c.level] || 0) + 1 }), {});
    console.log(`${r.url}: ${counts.FAIL || 0} fail, ${counts.WARN || 0} warn, ${counts.PASS || 0} pass`);
    for (const c of [...r.checks].sort((a, b) => order[a.level] - order[b.level])) console.log(`  ${c.level} ${c.item}: ${c.message}`);
  }
}

const isMain = () => {
  try { return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)); } catch { return false; }
};
if (isMain()) main(process.argv.slice(2));
