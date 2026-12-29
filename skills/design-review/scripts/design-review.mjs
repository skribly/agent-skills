#!/usr/bin/env node
/*
 * Mechanical half of the design-review skill. It reads the "Fails review" list of section 10.5 of the plan's design.md
 * and the cross-site checklist table of section 12 live, and scans built or source pages (html, astro, jsx, tsx, vue,
 * svelte, css) for what a script can see: emoji used as icons, purple or blue gradients, glass effects, stock
 * illustration hosts, images without alt, the landmarks and the single h1, the title, description, canonical and
 * hreflang rules, third-party scripts and cookies, and the wording bans: by default an IP address and prices, plus
 * the project's own forbidden terms from .skribly/wording.json ({"terms": ["..."]}) or the file given with --terms;
 * a hit on such a term is named by its position in the list, never by its text. What needs eyes (rhythm, a centred
 * hero, identical cards, a claim without a source) is printed as a manual list from the plan. Read-only.
 * Usage: node design-review.mjs rules | scan <file|dir>... [--page]      options: --plan <dir>  --terms <file>
 *        (plan default: .docs/plan or skriblyCore/.docs/plan)  --page treats every html file as a full page
 */
import { existsSync, readdirSync, readFileSync, realpathSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const EXT = /\.(html|astro|jsx|tsx|vue|svelte|css)$/;
const SKIP = new Set(['node_modules', '.git', 'dist', '.astro', '.next', 'coverage']);
const EMOJI = /\p{Emoji_Presentation}|\p{Extended_Pictographic}\uFE0F/u;
const STOCK = /(undraw\.co|storyset|unsplash\.com|pexels\.com|shutterstock|freepik|istockphoto|stock\.adobe|pixabay\.com)/i;
const GRADIENT = /(linear|radial|conic)-gradient\(([^;{}]*)\)/gi;
const WORDING = [[/\b\d{1,3}(?:\.\d{1,3}){3}\b(?!\.\d)/, 'holds an IP address'], [/\b(pricing|price list|cennik)\b/i, 'names prices']];
function stripTags(text, replace = '', empty = false) {
  let out = '';
  let from = 0;
  for (;;) {
    const open = text.indexOf('<', from);
    if (open < 0) return out + text.slice(from);
    const close = text.indexOf('>', open + 1);
    if (close < 0) return out + text.slice(from);
    if (close === open + 1 && !empty) {
      out += text.slice(from, open + 1);
      from = open + 1;
      continue;
    }
    out += text.slice(from, open) + (typeof replace === 'function' ? replace(text.slice(open, close + 1)) : replace);
    from = close + 1;
  }
}

const escapeTerm = (term) => term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export function imgWithoutAlt(line) {
  const lower = line.toLowerCase();
  const word = (c) => c !== undefined && /\w/.test(c);
  let from = 0;
  for (;;) {
    const at = lower.indexOf('<img', from);
    if (at < 0) return false;
    from = at + 4;
    if (word(lower[at + 4])) continue;
    const close = lower.indexOf('>', at + 4);
    if (close < 0) continue;
    let alt = false;
    let k = lower.indexOf('alt=', at + 4);
    while (k >= 0 && k < close) {
      if (!word(lower[k - 1])) { alt = true; break; }
      k = lower.indexOf('alt=', k + 1);
    }
    if (!alt) return true;
  }
}

export function termRules(terms = []) {
  return terms.filter((t) => typeof t === 'string' && t.trim()).map((t, i) => [new RegExp(`(?<![\\p{L}\\p{N}])${escapeTerm(t.trim())}(?![\\p{L}\\p{N}])`, 'iu'), `names forbidden term #${i + 1} of the project list`]);
}

export function readTerms(explicit, cwd = process.cwd()) {
  const file = explicit ? path.resolve(explicit) : path.join(cwd, '.skribly', 'wording.json');
  if (!existsSync(file)) {
    if (explicit) throw new Error(`no terms file at ${explicit}`);
    return [];
  }
  const list = JSON.parse(readFileSync(file, 'utf8')).terms;
  if (!Array.isArray(list)) throw new Error(`${file} is not {"terms": [...]}`);
  return list;
}

export function findPlan(explicit, cwd = process.cwd()) {
  const candidates = explicit ? [explicit] : [path.join(cwd, '.docs/plan'), path.join(cwd, 'skriblyCore/.docs/plan'), path.join(cwd, '../skriblyCore/.docs/plan')];
  const hit = candidates.map((c) => path.resolve(c)).find((c) => existsSync(path.join(c, 'design.md')));
  if (!hit) throw new Error('no plan folder with design.md found; pass --plan <dir>');
  return hit;
}

const section = (text, re) => {
  const start = text.search(re);
  if (start < 0) return null;
  const rest = text.slice(start).split('\n').slice(1);
  const end = rest.findIndex((l) => /^#{1,4} /.test(l));
  return (end < 0 ? rest : rest.slice(0, end)).join('\n');
};

export function readRules(plan) {
  const text = readFileSync(path.join(plan, 'design.md'), 'utf8');
  const s105 = section(text, /^#{2,4} 10\.5\b/m);
  const line = s105 && s105.split('\n').find((l) => /^- \*\*Fails review:\*\*/.test(l));
  if (!line) throw new Error('design.md 10.5 has no "Fails review" line');
  const fails = line.replace(/^- \*\*Fails review:\*\*\s*/, '').replace(/\.$/, '').split(';').map((s) => s.trim()).filter(Boolean);
  const s12 = section(text, /^#{2,4} 12\./m);
  if (!s12) throw new Error('design.md has no section 12');
  const rows = s12.split('\n').filter((l) => /^\| \d+ \|/.test(l)).map((l) => {
    const c = l.split(/(?<!\\)\|/).map((x) => x.trim().replaceAll('\\|', '|'));
    return { n: Number(c[1]), area: c[2], rule: c[3], checkedBy: c[4] };
  });
  if (!rows.length) throw new Error('section 12 has no table rows');
  return { fails, rows };
}

export function rowLabel(rule, rows) {
  const m = rule.match(/^row (.+)$/);
  const hit = m && rows && rows.find((r) => r.area.toLowerCase() === m[1].toLowerCase());
  return hit ? `row ${hit.n} ${hit.area}` : rule;
}

function hue(hex) {
  const h = hex.length === 4 ? [...hex.slice(1)].map((c) => c + c).join('') : hex.slice(1);
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
  const max = Math.max(r, g, b); const min = Math.min(r, g, b);
  if (max - min < 0.15) return null;
  const d = max - min;
  const x = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return (x * 60 + 360) % 360;
}

export function coolGradient(value) {
  if (/\b(purple|violet|indigo|blue)\b/i.test(value)) return true;
  return (value.match(/#[0-9a-f]{6}\b|#[0-9a-f]{3}\b/gi) || []).some((c) => { const h = hue(c); return h !== null && h >= 200 && h <= 300; });
}

const reviewLowerChar = (char) => char.toLowerCase();

function firstOfTwo(text, first, second, from) {
  const a = text.indexOf(first, from);
  const b = text.indexOf(second, from);
  if (a < 0) return b;
  if (b < 0) return a;
  return Math.min(a, b);
}

function reviewDescription(text) {
  const lower = text.replace(/[A-Z]/g, reviewLowerChar);
  let segment = 0;
  while (segment <= text.length) {
    let end = text.indexOf('>', segment);
    if (end < 0) end = text.length;
    const open = lower.indexOf('<meta', segment);
    if (open >= 0 && open + 5 <= end) {
      const name = firstOfTwo(lower, 'name="description"', "name='description'", open + 5);
      if (name >= 0 && name + 'name="description"'.length <= end) {
        const contents = [];
        let content = firstOfTwo(lower, 'content="', "content='", name + 'name="description"'.length);
        while (content >= 0 && content + 'content="'.length <= end) {
          contents.push(content + 'content="'.length);
          if (contents.length > 2) contents.shift();
          content = firstOfTwo(lower, 'content="', "content='", content + 'content="'.length);
        }
        for (const start of contents.toReversed()) {
          const close = firstOfTwo(text, '"', "'", start);
          if (close >= 0) return text.slice(start, close);
        }
        if (contents.length) return undefined;
      }
    }
    segment = end + 1;
  }
  return undefined;
}

const isReviewWord = (char) => char !== undefined && /[A-Za-z0-9_]/.test(char);
const REVIEW_SCRIPT_SRC = /\bsrc=["']https?:\/\//g;
const REVIEW_LANG = /\blang=/g;
const REVIEW_CONTENT = /href=["']#content["']/g;

function hasReviewTag(text, tag, attribute) {
  const lower = text.replace(/[A-Z]/g, reviewLowerChar);
  for (const part of lower.split('>')) {
    let at = part.indexOf(tag);
    while (at >= 0 && tag === '<script' && isReviewWord(part[at + tag.length])) {
      at = part.indexOf(tag, at + 1);
    }
    if (at < 0) continue;
    attribute.lastIndex = at + tag.length;
    if (attribute.test(part)) return true;
  }
  return false;
}

export function scanText(text, file, { page = false, cookies = ['sk-theme', 'sk-a11y'], terms = [] } = {}) {
  const out = [];
  const wording = [...WORDING, ...termRules(terms)];
  const lines = text.split('\n');
  const add = (i, level, rule, message) => out.push({ file, line: i + 1, level, rule, message });
  lines.forEach((l, i) => {
    if (/^\s*(\/\/|\/\*|\*|<!--)/.test(l) && !EMOJI.test(l)) return;
    if (EMOJI.test(stripTags(l, (t) => (/\b(aria-hidden|alt|title)=/.test(t) ? '' : t), true))) add(i, 'fail', 'emoji used as icons', 'an emoji sits in the page; draw the icon on the kit grid');
    for (const m of l.matchAll(GRADIENT)) if (coolGradient(m[2])) add(i, 'fail', 'purple and blue gradients', `gradient ${m[0].slice(0, 60)}`);
    if (/backdrop-filter|backdrop-blur|-webkit-backdrop-filter/.test(l)) add(i, 'fail', 'glass effects as decoration', 'backdrop blur found; allowed only when it carries meaning');
    if (STOCK.test(l)) add(i, 'fail', 'stock illustrations', 'a stock illustration or photo host is referenced');
    if (imgWithoutAlt(l)) add(i, 'fail', 'row Accessibility', '<img> without alt (use alt="" when decorative)');
    for (const [re, what] of wording) if (re.test(l) && /\.(html|astro|jsx|tsx|vue|svelte)$/.test(file)) add(i, 'fail', 'row Wording', what);
    if (hasReviewTag(l, '<script', REVIEW_SCRIPT_SRC)) add(i, 'fail', 'row Analytics', 'a third-party script origin');
    const cookie = l.match(/document\.cookie\s*=\s*[`'"]([\w-]+)=/);
    if (cookie && !cookies.includes(cookie[1])) add(i, 'fail', 'row Analytics', `cookie ${cookie[1]}; only ${cookies.join(' and ')} are allowed`);
  });
  if (/hero/i.test(text) && /text-center|text-align:\s*center/.test(text) && GRADIENT.test(text)) { GRADIENT.lastIndex = 0; add(0, 'warn', 'a centred hero with a gradient blob', 'a hero is centred and uses a gradient; look at it'); }
  GRADIENT.lastIndex = 0;
  const cards = [...text.matchAll(/class=["']([^"']*\bcard\b[^"']*)["']/g)].map((m) => m[1]);
  const top = Object.entries(cards.reduce((a, c) => ({ ...a, [c]: (a[c] || 0) + 1 }), {})).find(([, n]) => n >= 3);
  if (top && /<svg|<img|icon/i.test(text)) add(0, 'warn', 'three identical feature cards with icons', `${top[1]} cards share class "${top[0]}"; vary them or cut them`);
  if (page && /<html\b/i.test(text)) {
    const meta = (re) => (text.match(re) || [])[1];
    if (!hasReviewTag(text, '<html', REVIEW_LANG)) add(0, 'fail', 'row hreflang', '<html> has no lang');
    const h1 = (text.match(/<h1\b/gi) || []).length;
    if (h1 !== 1) add(0, 'fail', 'row Skip link and landmarks', `${h1} <h1> elements; exactly one`);
    for (const tag of ['header', 'nav', 'main', 'footer']) if ((text.match(new RegExp(`<${tag}\\b`, 'gi')) || []).length !== 1) add(0, 'fail', 'row Skip link and landmarks', `needs exactly one <${tag}>`);
    if (!hasReviewTag(text, '<a', REVIEW_CONTENT)) add(0, 'fail', 'row Skip link and landmarks', 'no skip link to #content');
    const title = meta(/<title>([^<]*)<\/title>/i);
    if (!title) add(0, 'fail', 'row Titles', 'no <title>');
    else if (!/Skribly/.test(title)) add(0, 'fail', 'row Titles', `title "${title}" lacks "| Skribly <site>"`);
    const desc = reviewDescription(text);
    if (!desc || desc.length < 50 || desc.length > 160) add(0, 'fail', 'row Meta', `description is ${desc ? desc.length : 'missing'}; 50 to 160 characters`);
    for (const [re, what] of [[/rel=["']canonical["']/i, 'canonical link'], [/name=["']theme-color["']/i, 'theme-color'], [/property=["']og:image["']/i, 'og:image'], [/name=["']twitter:card["']/i, 'twitter:card']]) if (!re.test(text)) add(0, 'fail', 'row Meta', `no ${what}`);
    if (/hreflang=/i.test(text) && !/hreflang=["']x-default["']/i.test(text)) add(0, 'fail', 'row hreflang', 'hreflang present without x-default');
    if (!/application\/ld\+json/i.test(text)) add(0, 'fail', 'row JSON-LD', 'no JSON-LD graph');
  }
  return out;
}

function files(target) {
  const st = statSync(target);
  if (st.isFile()) return [target];
  return readdirSync(target).filter((n) => !SKIP.has(n)).flatMap((n) => files(path.join(target, n)));
}

export function scan(targets, { page = false, cookies, terms } = {}) {
  return targets.flatMap((t) => files(t).filter((f) => EXT.test(f)).flatMap((f) => scanText(readFileSync(f, 'utf8'), f, { page: page || /\.html$/.test(f), cookies, terms })));
}

function main(argv) {
  const opt = {};
  const args = [];
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--plan') opt.plan = argv[++i];
    else if (argv[i] === '--page') opt.page = true;
    else if (argv[i] === '--terms') opt.terms = argv[++i];
    else args.push(argv[i]);
  }
  const [cmd, ...rest] = args;
  try {
    if (cmd === 'rules') {
      const { fails, rows } = readRules(findPlan(opt.plan));
      console.log('Fails review (10.5):');
      fails.forEach((f) => console.log(`- ${f}`));
      console.log('\nChecklist (section 12):');
      rows.forEach((r) => console.log(`${r.n}. ${r.area}: ${r.rule} [${r.checkedBy}]`));
    } else if (cmd === 'scan' && rest.length) {
      let plan = null;
      try { plan = readRules(findPlan(opt.plan)); } catch (error) { plan = { error: error.message }; }
      const allowed = plan.rows && (plan.rows.find((r) => /^analytics$/i.test(r.area))?.rule.match(/`([\w-]+)`/g) || []).map((c) => c.slice(1, -1));
      const found = scan(rest, { page: opt.page, cookies: allowed && allowed.length ? allowed : undefined, terms: readTerms(opt.terms) });
      for (const f of found) console.log(`${f.level.toUpperCase().padEnd(4)} ${f.file}:${f.line} ${rowLabel(f.rule, plan.rows)}: ${f.message}`);
      const tally = `${found.filter((f) => f.level === 'fail').length} fail, ${found.filter((f) => f.level === 'warn').length} warn.`;
      if (plan.fails) {
        console.log(`\n${tally} Manual, from the plan (10.5), judge by eye:`);
        plan.fails.forEach((f) => console.log(`- ${f}`));
      } else console.log(`\n${tally} Manual list skipped: ${plan.error}`);
      if (found.some((f) => f.level === 'fail')) process.exit(1);
    } else {
      console.error('usage: design-review.mjs rules | scan <file|dir>... [--page]  [--plan <dir>]  [--terms <file>]');
      process.exit(2);
    }
  } catch (error) {
    console.error(`error: ${error.message}`);
    process.exit(1);
  }
}

const isMain = () => {
  try { return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)); } catch { return false; }
};
if (isMain()) main(process.argv.slice(2));
