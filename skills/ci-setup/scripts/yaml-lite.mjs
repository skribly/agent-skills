/*
 * Small YAML reader for config files (OpenAPI, docker compose, CI workflows, locale files). No dependencies.
 * Supports block mappings and sequences, "- key: value" items, quoted and plain scalars, flow [..] / {..},
 * literal | and folded > blocks, comments and anchors (aliases resolve to null). Not a full YAML 1.2 parser.
 * Shared by several skills (copied by `agent-skills manifest --write`; edit shared/scripts/yaml-lite.mjs).
 */

export class YamlError extends Error {}

function stripComment(line) {
  let quote = '';
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (quote) {
      if (c === quote && (quote === "'" || line[i - 1] !== '\\')) quote = '';
    } else if (c === '"' || c === "'") {
      if (i === 0 || /[\s:[{,-]/.test(line[i - 1])) quote = c;
    } else if (c === '#' && (i === 0 || /\s/.test(line[i - 1]))) {
      return line.slice(0, i);
    }
  }
  return line;
}

function splitKey(content) {
  let quote = '';
  for (let i = 0; i < content.length; i++) {
    const c = content[i];
    if (quote) {
      if (c === quote) quote = '';
    } else if ((c === '"' || c === "'") && i === 0) {
      quote = c;
    } else if (c === ':' && (i === content.length - 1 || content[i + 1] === ' ' || content[i + 1] === '\t')) {
      return [content.slice(0, i).trim(), content.slice(i + 1).trim()];
    } else if ((c === '[' || c === '{') && i === 0) {
      return null;
    }
  }
  return null;
}

function unquoteKey(key) {
  if (/^".*"$/.test(key)) return JSON.parse(key);
  if (/^'.*'$/.test(key)) return key.slice(1, -1).replace(/''/g, "'");
  return key;
}

export function scalar(raw) {
  let v = raw.trim().replace(/^&\S+\s*/, '');
  if (v === '' || v === '~' || v === 'null' || v === 'Null' || v === 'NULL') return null;
  if (/^\*\S+$/.test(v)) return null;
  if (/^!!?\w+\s+/.test(v)) v = v.replace(/^!!?\w+\s+/, '');
  if (v.startsWith('"')) {
    try { return JSON.parse(v); } catch { return v.slice(1, -1); }
  }
  if (v.startsWith("'")) return v.replace(/^'|'$/g, '').replace(/''/g, "'");
  if (v.startsWith('[') || v.startsWith('{')) return flow(v);
  if (v === 'true' || v === 'True') return true;
  if (v === 'false' || v === 'False') return false;
  if (/^[-+]?\d+$/.test(v) && v.length < 16) return Number(v);
  if (/^[-+]?(\d+\.\d*|\.\d+)([eE][-+]?\d+)?$/.test(v)) return Number(v);
  return v;
}

function flow(text) {
  let i = 0;
  const ws = () => { while (i < text.length && /\s/.test(text[i])) i++; };
  const value = () => {
    ws();
    if (text[i] === '[') {
      i++;
      const arr = [];
      ws();
      if (text[i] === ']') { i++; return arr; }
      for (;;) {
        arr.push(value());
        ws();
        if (text[i] === ',') { i++; ws(); if (text[i] === ']') { i++; return arr; } continue; }
        if (text[i] === ']') { i++; return arr; }
        throw new YamlError(`bad flow sequence: ${text}`);
      }
    }
    if (text[i] === '{') {
      i++;
      const obj = {};
      ws();
      if (text[i] === '}') { i++; return obj; }
      for (;;) {
        ws();
        const start = i;
        while (i < text.length && text[i] !== ':' && text[i] !== ',' && text[i] !== '}') i++;
        const key = unquoteKey(text.slice(start, i).trim());
        let val = null;
        if (text[i] === ':') { i++; val = value(); }
        obj[key] = val;
        ws();
        if (text[i] === ',') { i++; continue; }
        if (text[i] === '}') { i++; return obj; }
        throw new YamlError(`bad flow mapping: ${text}`);
      }
    }
    if (text[i] === '"' || text[i] === "'") {
      const q = text[i];
      const start = i++;
      while (i < text.length && !(text[i] === q && text[i - 1] !== '\\')) i++;
      i++;
      return scalar(text.slice(start, i));
    }
    const start = i;
    while (i < text.length && !/[,\]}]/.test(text[i])) i++;
    return scalar(text.slice(start, i));
  };
  return value();
}

export function parseYaml(text) {
  const lines = [];
  for (const raw of String(text).replace(/^\uFEFF/, '').replace(/\t/g, '  ').split(/\r?\n/)) {
    if (/^(---|\.\.\.)\s*$/.test(raw) || /^%/.test(raw)) {
      if (lines.length && raw.startsWith('---')) break;
      continue;
    }
    lines.push(raw);
  }
  const items = lines.map((raw) => {
    const content = stripComment(raw).replace(/\s+$/, '');
    return { indent: raw.length - raw.trimStart().length, content: content.trim(), raw };
  });
  let i = 0;
  const skip = () => { while (i < items.length && !items[i].content) i++; };

  const blockScalar = (indent, style) => {
    const out = [];
    let base = -1;
    while (i < items.length && (!items[i].raw.trim() || items[i].indent > indent)) {
      const raw = items[i].raw;
      if (raw.trim() && base < 0) base = items[i].indent;
      out.push(raw.trim() ? raw.slice(base) : '');
      i++;
    }
    while (out.length && !out[out.length - 1]) out.pop();
    return style.startsWith('>') ? out.join('\n').replace(/([^\n])\n(?=[^\n])/g, '$1 ') : out.join('\n');
  };

  const valueAfterKey = (rest, indent) => {
    if (/^[|>][+-]?\d*$/.test(rest)) return blockScalar(indent, rest);
    if (rest && !/^&\S+$/.test(rest)) return scalar(rest);
    skip();
    if (i >= items.length) return null;
    const next = items[i];
    if (next.indent > indent) return block(next.indent);
    if (next.indent === indent && /^-(\s|$)/.test(next.content)) return block(indent);
    return null;
  };

  const mapping = (indent, first) => {
    const obj = {};
    let pending = first;
    for (;;) {
      let content;
      if (pending !== undefined) {
        content = pending;
        pending = undefined;
      } else {
        skip();
        if (i >= items.length || items[i].indent !== indent || /^-(\s|$)/.test(items[i].content)) break;
        content = items[i].content;
      }
      const kv = splitKey(content);
      if (!kv) {
        i++;
        continue;
      }
      i++;
      const key = unquoteKey(kv[0]);
      obj[key === '<<' ? '__merge' : key] = valueAfterKey(kv[1], indent);
    }
    return obj;
  };

  const sequence = (indent) => {
    const arr = [];
    for (;;) {
      skip();
      if (i >= items.length || items[i].indent !== indent || !/^-(\s|$)/.test(items[i].content)) break;
      const rest = items[i].content.replace(/^-\s*/, '');
      const offset = indent + (items[i].content.length - rest.length);
      if (!rest) {
        i++;
        skip();
        arr.push(i < items.length && items[i].indent > indent ? block(items[i].indent) : null);
      } else if (splitKey(rest) && !/^["'[{]/.test(rest)) {
        arr.push(mapping(offset, rest));
      } else if (/^-(\s|$)/.test(rest)) {
        items[i] = { ...items[i], indent: offset, content: rest };
        arr.push(sequence(offset));
      } else {
        i++;
        arr.push(scalar(rest));
      }
    }
    return arr;
  };

  function block(indent) {
    skip();
    if (i >= items.length) return null;
    return /^-(\s|$)/.test(items[i].content) ? sequence(indent) : mapping(indent);
  }

  skip();
  if (i >= items.length) return null;
  const first = items[i];
  if (!splitKey(first.content) && !/^-(\s|$)/.test(first.content)) return scalar(first.content);
  return block(first.indent);
}
