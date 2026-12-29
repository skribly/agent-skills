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

const isLinkSpace = (char) => /\s/.test(char);

function markdownLinkMatches(text) {
  const matches = [];
  let at = text.indexOf('[');
  let stopStart = -1;
  let stop = -1;
  let tailEnd = -1;
  while (at >= 0) {
    const close = text.indexOf(']', at + 1);
    if (close < 0) break;
    let next = close + 1;
    if (text[close + 1] === '(') {
      const urlStart = close + 2;
      if (!(stopStart >= 0 && urlStart >= stopStart && urlStart <= stop)) {
        stopStart = urlStart;
        stop = urlStart;
        while (stop < text.length && text[stop] !== ')' && !isLinkSpace(text[stop])) stop += 1;
        tailEnd = -1;
        if (text[stop] === ')') {
          tailEnd = stop + 1;
        } else if (stop < text.length) {
          let title = stop;
          while (title < text.length && isLinkSpace(text[title])) title += 1;
          if (text[title] === '"') {
            const quote = text.indexOf('"', title + 1);
            if (quote >= 0 && text[quote + 1] === ')') tailEnd = quote + 2;
          }
        }
      }
      if (urlStart < stop && tailEnd >= 0) {
        matches.push([text.slice(at, tailEnd), text.slice(at + 1, close), text.slice(urlStart, stop)]);
        next = tailEnd;
        stopStart = -1;
      }
    }
    at = text.indexOf('[', next);
  }
  return matches;
}

export function linkedFiles(markdown, accept) {
  const out = new Map();
  const text = String(markdown ?? '');
  for (const m of markdownLinkMatches(text)) {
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

const isTextSpace = (char) => /\s/.test(char);

function replaceEnclosed(line, mode) {
  const parts = [];
  let copied = 0;
  const opening = mode === 'mono' ? '{' : '[';
  const closing = mode === 'mono' ? '}' : ']';
  let at = line.indexOf(opening);
  let close = -1;
  let lastSpace = -1;
  while (at >= 0) {
    let next = at + 1;
    let content = -1;
    let url = 0;
    if (mode === 'mono') {
      if (line.startsWith('{{', at)) content = at + 2;
    } else if (mode === 'account') {
      if (line.startsWith('[~accountid:', at)) content = at + '[~accountid:'.length;
    } else if (mode === 'mention') {
      if (line.startsWith('[~', at)) content = at + 2;
    } else if (mode === 'url') {
      if (line.startsWith('[https://', at)) url = 'https://'.length;
      else if (line.startsWith('[http://', at)) url = 'http://'.length;
      if (url) content = at + 1;
    } else if (mode === 'link') {
      content = at + 1;
    }
    if (content >= 0) {
      if (close < at) {
        close = line.indexOf(closing, at + 1);
        if (close < 0) break;
        if (mode === 'url') {
          lastSpace = -1;
          for (let i = at + 1; i < close; i += 1) {
            if (isTextSpace(line[i])) lastSpace = i;
          }
        }
      }
      let replacement = null;
      let skip = -1;
      if (mode === 'link') {
        let pipe = content;
        while (pipe < close && line[pipe] !== '|') pipe += 1;
        if (pipe < close && pipe > content && pipe + 1 < close) {
          replacement = `[${line.slice(content, pipe)}](${line.slice(pipe + 1, close)})`;
        } else if (pipe < close && pipe === content) {
          skip = pipe + 1;
        } else {
          skip = close + 1;
        }
      } else if (mode === 'url') {
        if (content + url < close && lastSpace < content + url) {
          replacement = `<${line.slice(content, close)}>`;
        }
      } else if (content < close) {
        if (mode === 'mono') {
          if (line[close + 1] === '}') replacement = `\`${line.slice(content, close)}\``;
        } else if (mode === 'account') {
          replacement = '@user';
        } else if (mode === 'mention') {
          replacement = `@${line.slice(content, close)}`;
        }
      }
      if (replacement !== null) {
        const end = close + (mode === 'mono' ? 2 : 1);
        parts.push(line.slice(copied, at), replacement);
        copied = end;
        next = end;
      } else if (mode !== 'url') {
        next = skip >= 0 ? skip : close + 1;
      }
    }
    at = line.indexOf(opening, next);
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
    line = replaceEnclosed(
      replaceEnclosed(
        replaceEnclosed(
          replaceEnclosed(
            replaceEnclosed(line, 'mono'),
            'account'
          ),
          'mention'
        ),
        'link'
      ),
      'url'
    )
    line = line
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
