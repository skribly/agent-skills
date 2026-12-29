/*
 * This file contains text and formatting helpers shared by tracker integrations.
 * It normalizes content, formats values, and converts tracker text into Markdown.
 * Text helpers shared by the tracker mappers.
 */
import { createHash } from 'node:crypto';

export function stripComments(text) {
  let out = '';
  let from = 0;
  for (;;) {
    const open = text.indexOf('<!--', from);
    if (open < 0) return out + text.slice(from);
    const close = text.indexOf('-->', open + 4);
    if (close < 0) return out + text.slice(from);
    out += text.slice(from, open);
    from = close + 3;
  }
}

function trimLineEnds(text) {
  return text.split('\n').map((line) => {
    let end = line.length;
    while (end > 0 && (line[end - 1] === ' ' || line[end - 1] === '\t')) end -= 1;
    return end === line.length ? line : line.slice(0, end);
  }).join('\n');
}

export const clean = (value) => trimLineEnds(stripComments(String(value ?? '').replace(/\r\n?/g, '\n')))
  .replace(/\n{3,}/g, '\n\n')
  .trim();

export const oneLine = (value) => String(value ?? '').replace(/\s+/g, ' ').trim();

export const shortHash = (value) => createHash('sha1').update(String(value ?? '')).digest('hex').slice(0, 12);

const pad = (n) => String(n).padStart(2, '0');

export function formatDate(value) {
  if (!value) return '';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return String(value);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export const slugify = (value, max = 40) => String(value ?? '')
  .normalize('NFKD').replace(/[̀-ͯ]/g, '')
  .replace(/ł/g, 'l').replace(/Ł/g, 'L')
  .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
  .slice(0, max).replace(/-+$/, '');

export const humanSize = (bytes) => {
  if (!bytes && bytes !== 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
};

const IMAGE = /\.(png|jpe?g|gif|webp|svg|bmp|avif)$/i;
export const isImage = (name, type = '') => /^image\//i.test(type) || IMAGE.test(name || '');

export function linkedFiles(markdown, accept) {
  const out = new Map();
  const text = String(markdown ?? '');
  for (const m of text.matchAll(/!?\[([^\]]*)\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g)) {
    if (accept(m[2])) out.set(m[2], { name: m[1] || m[2].split('/').pop(), url: m[2] });
  }
  for (const m of text.matchAll(/<img\b[^>]*\bsrc=["']([^"']+)["'][^>]*>/gi)) {
    const alt = m[0].match(/\balt=["']([^"']*)["']/i)?.[1];
    if (accept(m[1])) out.set(m[1], { name: alt || m[1].split('/').pop(), url: m[1] });
  }
  return [...out.values()];
}

const MACRO_PLAIN = /\{(?:color|panel|noformat)\}/iy;
const MACRO_COLON = /\{(?:color|panel):/iy;

function withoutMacros(line) {
  const parts = [];
  let copied = 0;
  let at = line.indexOf('{');
  while (at >= 0) {
    let end = -1;
    MACRO_PLAIN.lastIndex = at;
    MACRO_COLON.lastIndex = at;
    if (MACRO_PLAIN.test(line)) {
      end = MACRO_PLAIN.lastIndex;
    } else if (MACRO_COLON.test(line)) {
      const close = line.indexOf('}', MACRO_COLON.lastIndex);
      if (close < 0) break;
      end = close + 1;
    }
    if (end >= 0) {
      parts.push(line.slice(copied, at));
      copied = end;
      at = line.indexOf('{', end);
    } else {
      at = line.indexOf('{', at + 1);
    }
  }
  if (copied === 0) return line;
  parts.push(line.slice(copied));
  return parts.join('');
}

export function jiraToMarkdown(input) {
  const out = [];
  let code = false;
  let quote = false;
  for (const raw of clean(input).split('\n')) {
    const fence = raw.match(/^\s*\{(code|noformat)(?::([^}]*))?\}(.*)$/i);
    if (!code && fence) {
      const lang = (fence[2] || '').split('|').find((p) => !p.includes('=')) || '';
      const rest = fence[3];
      const close = rest.search(/\{(code|noformat)\}/i);
      if (close >= 0) {
        out.push(`\`\`\`${lang}`, ...(rest.slice(0, close) ? [rest.slice(0, close)] : []), '```');
      } else {
        out.push(`\`\`\`${lang}`);
        if (rest) out.push(rest);
        code = true;
      }
      continue;
    }
    if (code) {
      const close = raw.search(/\{(code|noformat)\}/i);
      if (close >= 0) {
        if (close > 0) out.push(raw.slice(0, close));
        out.push('```');
        code = false;
      } else {
        out.push(raw);
      }
      continue;
    }
    let line = raw;
    if (/^\s*\{quote\}\s*$/i.test(line)) {
      quote = !quote;
      continue;
    }
    line = withoutMacros(line.replace(/\{quote\}/gi, ''));
    const heading = line.match(/^h([1-6])\.\s+(.*)$/);
    if (heading) line = `${'#'.repeat(Number(heading[1]))} ${heading[2]}`;
    else if (/^bq\.\s+/.test(line)) line = `> ${line.replace(/^bq\.\s+/, '')}`;
    else {
      const bullet = line.match(/^([*-]+)\s+(.*)$/);
      const numbered = line.match(/^(#+)\s+(.*)$/);
      if (bullet && !/^\*[^*\s].*\*$/.test(line)) line = `${'  '.repeat(bullet[1].length - 1)}- ${bullet[2]}`;
      else if (numbered) line = `${'   '.repeat(numbered[1].length - 1)}1. ${numbered[2]}`;
    }
    if (/^\s*\|\|/.test(line)) {
      const cells = line.trim().replace(/^\|\||\|\|$/g, '').split('||').map((c) => c.trim());
      line = `| ${cells.join(' | ')} |\n|${cells.map(() => '---').join('|')}|`;
    }
    line = line
      .replace(/\{\{([^}]+)\}\}/g, '`$1`')
      .replace(/\[~accountid:[^\]]+\]/g, '@user')
      .replace(/\[~([^\]]+)\]/g, '@$1')
      .replace(/\[([^|\]]+)\|([^\]]+)\]/g, '[$1]($2)')
      .replace(/\[(https?:\/\/[^\]\s]+)\]/g, '<$1>')
      .replace(/!([^!\s|]+\.[a-z0-9]{2,5})(\|[^!]*)?!/gi, '(image: $1)')
      .replace(/(^|[\s(])\*(\S[^*\n]*?\S|\S)\*(?=[\s).,:;!?]|$)/g, '$1**$2**')
      .replace(/(^|[\s(])_(\S[^_\n]*?\S|\S)_(?=[\s).,:;!?]|$)/g, '$1*$2*')
      .replace(/(^|\s)-(\S[^-\n]*?\S)-(?=\s|$)/g, '$1~~$2~~');
    out.push(quote ? `> ${line}`.trimEnd() : line);
  }
  if (code) out.push('```');
  return out.join('\n').trim();
}

export function withoutFinalSlashes(value) {
  let end = value.length;
  while (end > 0 && value[end - 1] === '/') end -= 1;
  return value.slice(0, end);
}
