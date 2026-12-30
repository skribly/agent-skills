#!/usr/bin/env node
/*
 * Reviews an OpenAPI 3 or Swagger 2 document the way a reviewer of an API design does. Alone it reports what makes an
 * API hard to use or to change: verbs in paths, mixed naming, a list without a limit, a write without its error
 * answers, several error shapes, an unprotected write, a missing operationId, numbers for money. With --against <old
 * document> or --base <git ref> it compares two versions and names every change that breaks a client that worked
 * before: a removed operation, parameter, answer or field, a new required input, a narrowed type or enum, a new demand
 * for a login. Local $ref targets are followed (a cycle stops); composed schemas (allOf) are merged, oneOf and anyOf
 * are compared by their number of variants only. JSON or the common YAML of such files; no network, nothing written.
 * Usage: node openapi-review.mjs <spec> [--against <old spec> | --base <ref>] [--json]
 *        exit 0 no high finding and nothing breaking, 1 otherwise, 2 usage or an unreadable document
 */
import { readFileSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { baseRef, oldText, readArgs, repoRoot, slash } from './diff-lines.mjs';
import { parseYaml } from './yaml-lite.mjs';

const METHODS = ['get', 'post', 'put', 'patch', 'delete'];
const VERB = /^(?:get|create|add|update|delete|remove|fetch|list|make|do|set|save|insert)(?=[A-Z_-]|$)/;
const LIMIT = /^(?:limit|page_?size|per_?page|first|size|max_?results|page\[(?:size|limit)\])$/i;
const MONEY = /^(?:\w{0,40}_)?(?:price|amount|total|cost|fee|balance|tax)$|(?:Price|Amount|Total|Cost|Fee|Balance|Tax)$/;
const MAX_DEPTH = 6;

export function load(text) {
  const spec = text.trimStart().startsWith('{') ? JSON.parse(text) : parseYaml(text);
  if (!spec || typeof spec !== 'object' || !spec.paths) throw new Error('not an OpenAPI document (no "paths")');
  return spec;
}

export function resolve(spec, value, seen = []) {
  if (!value || typeof value !== 'object' || !value.$ref) return value || {};
  const ref = String(value.$ref);
  if (!ref.startsWith('#/') || seen.includes(ref)) return {};
  let at = spec;
  for (const key of ref.slice(2).split('/').map((k) => k.replace(/~1/g, '/').replace(/~0/g, '~'))) at = at && Object.hasOwn(at, key) ? at[key] : undefined;
  return resolve(spec, at, [...seen, ref]);
}

function schemaOf(spec, raw) {
  const s = resolve(spec, raw);
  if (!Array.isArray(s.allOf)) return s;
  const all = [...s.allOf.map((p) => schemaOf(spec, p)), { ...s, allOf: undefined }];
  return { type: 'object', properties: Object.assign({}, ...all.map((p) => p.properties || {})), required: all.flatMap((p) => p.required || []) };
}

const bodyOf = (spec, op) => {
  const body = resolve(spec, op.requestBody);
  const content = body.content || {};
  const kind = Object.keys(content)[0];
  const old = (op.parameters || []).map((p) => resolve(spec, p)).find((p) => p.in === 'body');
  return { required: Boolean(body.required || old?.required), schema: kind ? content[kind].schema : old?.schema };
};
const answerSchema = (spec, answer) => {
  const a = resolve(spec, answer);
  const content = a.content || {};
  const kind = Object.keys(content)[0];
  return { kind, schema: kind ? content[kind].schema : a.schema };
};
const paramsOf = (spec, item, op) => {
  const all = [...(item.parameters || []), ...(op.parameters || [])].map((p) => resolve(spec, p)).filter((p) => p.name && p.in !== 'body');
  return new Map(all.map((p) => [`${p.in}:${p.name}`, p]));
};

export function operations(spec) {
  const out = new Map();
  for (const [route, rawItem] of Object.entries(spec.paths)) {
    const item = resolve(spec, rawItem);
    for (const method of METHODS) if (item?.[method]) out.set(`${method.toUpperCase()} ${route.replace(/\{[^}]*\}/g, '{}')}`, { method: method.toUpperCase(), route, op: item[method], item, secured: (item[method].security ?? spec.security ?? []).some((s) => Object.keys(s || {}).length) });
  }
  return out;
}

export function design(spec) {
  const findings = [];
  const add = (severity, where, rule, message) => findings.push({ severity, where, rule, message });
  const errors = new Map();
  const styles = { snake: 0, camel: 0 };
  const count = (name) => { if (/^[a-z]+(?:_[a-z0-9]+)+$/.test(name)) styles.snake += 1; else if (/^[a-z]+(?:[A-Z][a-z0-9]*)+$/.test(name)) styles.camel += 1; };
  const ids = new Map();
  const visited = new Set();
  const walk = (raw, where, depth) => {
    const s = schemaOf(spec, raw);
    if (visited.has(s) || depth > MAX_DEPTH) return;
    visited.add(s);
    if (s.items) walk(s.items, where, depth + 1);
    for (const [name, prop] of Object.entries(s.properties || {})) {
      count(name);
      const p = resolve(spec, prop);
      if (MONEY.test(name) && p.type === 'number') add('medium', where, 'money-as-float', `${name} is a number: send whole minor units (integer) or a decimal string, with the currency`);
      if (p.type === 'string' && /(?:_at|At|_date|Date)$/.test(name) && !p.format) add('low', where, 'date-without-format', `${name} has no format: date-time (with an offset) or date`);
      walk(prop, where, depth + 1);
    }
  };
  for (const { method, route, op, item, secured } of operations(spec).values()) {
    const where = `${method} ${route}`;
    const names = route.split('/').filter((s) => s && !s.startsWith('{'));
    for (const s of names) {
      if (VERB.test(s)) add('medium', where, 'verb-in-path', `"${s}": the method is the verb, the path names the thing`);
      if (/[A-Z]|_/.test(s)) add('low', where, 'path-style', `"${s}": lower case with hyphens`);
    }
    if (!op.operationId) add('low', where, 'no-operation-id', 'generated clients need a stable operationId');
    else if (ids.has(op.operationId)) add('high', where, 'duplicate-operation-id', `${op.operationId} also names ${ids.get(op.operationId)}`);
    else ids.set(op.operationId, where);
    const params = paramsOf(spec, item, op);
    for (const name of route.match(/\{([^}]*)\}/g) || []) if (!params.has(`path:${name.slice(1, -1)}`)) add('high', where, 'undeclared-parameter', `${name} is in the path and not in the parameters`);
    const responses = Object.entries(op.responses || {});
    const codes = responses.map(([c]) => c);
    const ok = responses.find(([c]) => /^2/.test(c));
    if (!ok) add('high', where, 'no-success-answer', 'no 2xx answer is described');
    const has = (code) => codes.includes(code) || codes.includes(`${code[0]}XX`) || codes.includes('default');
    if (method !== 'GET' && !secured) add('medium', where, 'open-write', 'a write anyone may call: is that meant?');
    if (secured && !has('401')) add('low', where, 'missing-error', 'needs a login but does not describe 401');
    if (/\}$/.test(route) && !has('404')) add('low', where, 'missing-error', 'names one thing but does not describe 404');
    if (bodyOf(spec, op).schema && !has('400') && !has('422')) add('medium', where, 'missing-error', 'takes a body but does not say how invalid input is answered (400 or 422)');
    if (ok) {
      const schema = schemaOf(spec, answerSchema(spec, ok[1]).schema);
      const list = schema.type === 'array' || (method === 'GET' && !/\}$/.test(route) && Object.values(schema.properties || {}).some((p) => resolve(spec, p).type === 'array'));
      if (schema.type === 'array') add('medium', where, 'bare-array', 'the answer is an array: wrap it in an object, or nothing (a cursor, a total) can ever be added');
      if (method === 'GET' && list && ![...params.values()].some((p) => LIMIT.test(p.name))) add('medium', where, 'unbounded-list', 'a list with no limit parameter: page it before it has a million rows');
      walk(schema, where, 0);
    }
    for (const [code, answer] of responses.filter(([c]) => /^[45]/.test(c))) {
      const { schema } = answerSchema(spec, answer);
      if (!schema) continue;
      const shape = Object.keys(schemaOf(spec, schema).properties || {}).sort().join(',');
      if (shape) errors.set(shape, [...(errors.get(shape) || []), `${where} ${code}`]);
    }
    if (bodyOf(spec, op).schema) walk(bodyOf(spec, op).schema, where, 0);
  }
  if (errors.size > 1) add('medium', [...errors.values()].map((w) => w[0]).slice(0, 3).join('; '), 'mixed-errors', `${errors.size} error shapes: one for the whole API (application/problem+json, RFC 9457)`);
  if (styles.snake && styles.camel) add('low', 'schemas', 'mixed-naming', `${styles.snake} field(s) in snake_case and ${styles.camel} in camelCase: one style`);
  return findings;
}

function compareSchema(before, after, input, where, add, path_ = '', depth = 0) {
  const [a, b] = [schemaOf(before.spec, before.schema), schemaOf(after.spec, after.schema)];
  if (depth > MAX_DEPTH || !Object.keys(a).length || !Object.keys(b).length) return;
  const name = path_ || (input ? 'the request body' : 'the answer');
  const types = (s) => [s.type].flat().filter(Boolean).concat(s.nullable ? ['null'] : []);
  const [ta, tb] = [types(a), types(b)];
  if (ta.length && tb.length) {
    const lost = ta.filter((t) => !tb.includes(t) && !(input && t === 'integer' && tb.includes('number')));
    const gained = tb.filter((t) => !ta.includes(t) && !(!input && t === 'integer' && ta.includes('number')));
    if (input ? lost.length : gained.length) add(where, 'type', `${name}: ${ta.join('|')} -> ${tb.join('|')}`);
  }
  if (Array.isArray(a.enum) && Array.isArray(b.enum)) {
    const gone = a.enum.filter((v) => !b.enum.includes(v));
    const extra = b.enum.filter((v) => !a.enum.includes(v));
    if (input && gone.length) add(where, 'enum', `${name}: no longer accepts ${gone.join(', ')}`);
    if (!input && extra.length) add(where, 'enum', `${name}: may now be ${extra.join(', ')}, which an old client does not know`);
  } else if (input && !a.enum && Array.isArray(b.enum)) add(where, 'enum', `${name}: now only ${b.enum.join(', ')}`);
  for (const key of ['maxLength', 'maximum', 'maxItems']) if (input && b[key] !== undefined && (a[key] === undefined || b[key] < a[key])) add(where, 'limit', `${name}: ${key} ${a[key] ?? 'none'} -> ${b[key]}`);
  for (const key of ['minLength', 'minimum', 'minItems']) if (input && b[key] !== undefined && b[key] > (a[key] ?? (key === 'minimum' ? -Infinity : 0))) add(where, 'limit', `${name}: ${key} ${a[key] ?? 'none'} -> ${b[key]}`);
  for (const kind of ['oneOf', 'anyOf']) if (a[kind] && b[kind] && a[kind].length !== b[kind].length) add(where, 'variants', `${name}: ${a[kind].length} -> ${b[kind].length} variants, compare them by eye`);
  const [pa, pb] = [a.properties || {}, b.properties || {}];
  for (const field of Object.keys(pa)) {
    const at = path_ ? `${path_}.${field}` : field;
    if (!Object.hasOwn(pb, field)) { if (!input || b.additionalProperties === false) add(where, 'field-removed', `${at} is gone from ${input ? 'the request body' : 'the answer'}`); continue; }
    if (!input && (a.required || []).includes(field) && !(b.required || []).includes(field)) add(where, 'field-optional', `${at} was always in the answer and may now be missing`);
    compareSchema({ spec: before.spec, schema: pa[field] }, { spec: after.spec, schema: pb[field] }, input, where, add, at, depth + 1);
  }
  if (input) for (const field of b.required || []) if (!(a.required || []).includes(field)) add(where, 'field-required', `${path_ ? `${path_}.` : ''}${field} is now required`);
  if (a.items && b.items) compareSchema({ spec: before.spec, schema: a.items }, { spec: after.spec, schema: b.items }, input, where, add, `${path_}[]`, depth + 1);
}

export function breaking(oldSpec, newSpec) {
  const out = [];
  const add = (where, rule, message) => out.push({ where, rule, message });
  const now = operations(newSpec);
  for (const [key, before] of operations(oldSpec)) {
    const where = `${before.method} ${before.route}`;
    const after = now.get(key);
    if (!after) { add(where, 'operation-removed', before.op.deprecated ? 'gone (it was marked deprecated)' : 'gone, and it was never marked deprecated'); continue; }
    if (!before.secured && after.secured) add(where, 'login-required', 'worked without a login, now needs one');
    const [pa, pb] = [paramsOf(oldSpec, before.item, before.op), paramsOf(newSpec, after.item, after.op)];
    for (const [id, p] of pb) {
      if (p.in === 'path') continue;
      if (p.required && !pa.get(id)?.required) add(where, 'parameter-required', `${p.in} parameter ${p.name} is now required`);
      if (pa.has(id)) compareSchema({ spec: oldSpec, schema: pa.get(id).schema || pa.get(id) }, { spec: newSpec, schema: p.schema || p }, true, where, add, `${p.in} ${p.name}`);
    }
    for (const [id, p] of pa) if (p.in !== 'path' && !pb.has(id)) add(where, 'parameter-removed', `${p.in} parameter ${p.name} is gone`);
    const [ba, bb] = [bodyOf(oldSpec, before.op), bodyOf(newSpec, after.op)];
    if (bb.required && !ba.required) add(where, 'body-required', 'the request body is now required');
    if (ba.schema && bb.schema) compareSchema({ spec: oldSpec, schema: ba.schema }, { spec: newSpec, schema: bb.schema }, true, where, add);
    for (const [code, answer] of Object.entries(before.op.responses || {})) {
      if (!/^2/.test(code)) continue;
      const next = after.op.responses?.[code];
      if (!next) { add(where, 'answer-removed', `no longer answers ${code}`); continue; }
      compareSchema({ spec: oldSpec, schema: answerSchema(oldSpec, answer).schema }, { spec: newSpec, schema: answerSchema(newSpec, next).schema }, false, where, add);
    }
  }
  const old = operations(oldSpec);
  return { breaking: out, added: [...now].filter(([k]) => !old.has(k)).map(([, o]) => `${o.method} ${o.route}`) };
}

const ORDER = { high: 0, medium: 1, low: 2 };

export function format(r) {
  const lines = [];
  if (r.diff) {
    lines.push(`openapi-review: ${r.diff.breaking.length} breaking change(s) against ${r.against}, ${r.diff.added.length} operation(s) added`);
    lines.push(...r.diff.breaking.map((b) => `breaking  ${b.where}  ${b.rule}  ${b.message}`), ...r.diff.added.map((a) => `added     ${a}`));
  }
  lines.push(`design: ${r.operations} operation(s), ${r.findings.length} finding(s)`);
  for (const f of r.findings.slice(0, 40)) lines.push(`${f.severity.padEnd(6)}  ${f.where}  ${f.rule}  ${f.message}`);
  if (r.findings.length > 40) lines.push(`... ${r.findings.length - 40} more (--json lists all)`);
  return lines.join('\n');
}

function main(argv) {
  let result;
  let opts;
  try {
    opts = readArgs(argv, ['against', 'base']);
    if (opts._.length !== 1 || opts.help || (opts.against && opts.base)) throw new Error('usage: openapi-review.mjs <spec> [--against <old spec> | --base <ref>] [--json]');
    const spec = load(readFileSync(opts._[0], 'utf8'));
    let old = null;
    let against = opts.against;
    if (opts.against) old = load(readFileSync(opts.against, 'utf8'));
    if (opts.base) {
      const root = repoRoot();
      if (!root) throw new Error('--base needs a git repository');
      const ref = baseRef(root, opts.base);
      const text = oldText(root, ref, slash(path.relative(root, realpathSync(opts._[0]))));
      if (text === null) throw new Error(`${opts._[0]} does not exist at ${ref}`);
      old = load(text);
      against = ref;
    }
    result = { operations: operations(spec).size, against, diff: old ? breaking(old, spec) : null, findings: design(spec).sort((a, b) => ORDER[a.severity] - ORDER[b.severity]) };
  } catch (error) { console.error(error.message.startsWith('usage') ? error.message : `openapi-review: ${error.message}`); return 2; }
  console.log(opts.json ? JSON.stringify(result, null, 2) : format(result));
  return result.diff?.breaking.length || result.findings.some((f) => f.severity === 'high') ? 1 : 0;
}

const isMain = () => {
  try { return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)); } catch { return false; }
};
if (isMain()) process.exitCode = main(process.argv.slice(2));
