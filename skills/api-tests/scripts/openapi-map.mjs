#!/usr/bin/env node
/*
 * One line per endpoint from an OpenAPI 3 / Swagger 2 spec (JSON or YAML), so the agent does not read a huge spec.
 * Usage: node openapi-map.mjs <spec.yaml|spec.json|URL> [--grep text] [--json]
 */

import { readFileSync, realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parseYaml } from './yaml-lite.mjs';

const METHODS = ['get', 'post', 'put', 'patch', 'delete', 'head', 'options'];

const refName = (schema) => {
  if (!schema) return '';
  if (schema.$ref) return String(schema.$ref).split('/').pop();
  if (schema.type === 'array') return `${refName(schema.items) || 'item'}[]`;
  if (schema.oneOf || schema.anyOf) return (schema.oneOf || schema.anyOf).map(refName).join('|');
  return schema.type || 'object';
};

export function summarise(spec) {
  if (!spec || typeof spec !== 'object' || !spec.paths) throw new Error('not an OpenAPI/Swagger document (no "paths")');
  const globalSecurity = spec.security;
  const endpoints = [];
  for (const [route, item] of Object.entries(spec.paths)) {
    if (!item || typeof item !== 'object') continue;
    const shared = item.parameters || [];
    for (const method of METHODS) {
      const op = item[method];
      if (!op) continue;
      const params = [...shared, ...(op.parameters || [])].filter((p) => p && p.name).map((p) => `${p.name}${p.in === 'path' ? '' : `:${p.in}`}${p.required && p.in !== 'path' ? '!' : ''}`);
      const content = op.requestBody?.content || {};
      const bodyType = Object.keys(content)[0];
      const body = bodyType ? refName(content[bodyType].schema) || bodyType : (op.parameters || []).find((p) => p?.in === 'body') ? refName(op.parameters.find((p) => p.in === 'body').schema) : '';
      const security = op.security ?? globalSecurity;
      const auth = Array.isArray(security) && security.length ? [...new Set(security.flatMap((s) => Object.keys(s || {})))].join(',') || 'optional' : 'public';
      endpoints.push({
        method: method.toUpperCase(),
        path: route,
        id: op.operationId || '',
        summary: String(op.summary || op.description || '').split('\n')[0].slice(0, 80),
        auth,
        params,
        body,
        responses: Object.keys(op.responses || {}),
        deprecated: Boolean(op.deprecated),
        tags: op.tags || []
      });
    }
  }
  const schemes = spec.components?.securitySchemes || spec.securityDefinitions || {};
  return {
    title: spec.info?.title || '',
    version: spec.info?.version || '',
    openapi: spec.openapi || spec.swagger || '',
    servers: (spec.servers || []).map((s) => s.url).concat(spec.host ? [`${(spec.schemes || ['https'])[0]}://${spec.host}${spec.basePath || ''}`] : []),
    security: Object.entries(schemes).map(([name, s]) => `${name} (${s.type}${s.scheme ? ` ${s.scheme}` : ''}${s.in ? ` in ${s.in}` : ''})`),
    endpoints
  };
}

export function format(s, grep = '') {
  const needle = grep.toLowerCase();
  const list = s.endpoints.filter((e) => !needle || `${e.method} ${e.path} ${e.id} ${e.summary} ${e.tags.join(' ')}`.toLowerCase().includes(needle));
  const out = [`${s.title} ${s.version} (OpenAPI ${s.openapi}) · ${s.endpoints.length} operations${grep ? `, ${list.length} matching "${grep}"` : ''}`];
  if (s.servers.length) out.push(`servers: ${s.servers.join(', ')}`);
  if (s.security.length) out.push(`security: ${s.security.join(', ')}`);
  for (const e of list) {
    out.push(`${e.method.padEnd(6)} ${e.path}${e.id ? `  ${e.id}` : ''}  [${e.auth}]${e.params.length ? ` params ${e.params.join(',')}` : ''}${e.body ? ` body ${e.body}` : ''} -> ${e.responses.join(',') || '?'}${e.deprecated ? ' DEPRECATED' : ''}`);
  }
  return out.join('\n');
}

export function parseSpec(text) {
  const trimmed = text.trimStart();
  return trimmed.startsWith('{') ? JSON.parse(text) : parseYaml(text);
}

async function main(argv) {
  const source = argv.find((a, i) => !a.startsWith('--') && argv[i - 1] !== '--grep');
  if (!source) {
    console.error('usage: node openapi-map.mjs <spec.yaml|spec.json|URL> [--grep text] [--json]');
    process.exit(2);
  }
  try {
    const text = /^https?:\/\//.test(source) ? await (await fetch(source, { signal: AbortSignal.timeout(30_000) })).text() : readFileSync(source, 'utf8');
    const summary = summarise(parseSpec(text));
    const grep = argv.includes('--grep') ? argv[argv.indexOf('--grep') + 1] : '';
    console.log(argv.includes('--json') ? JSON.stringify(summary, null, 2) : format(summary, grep));
  } catch (error) {
    console.error(`openapi-map: ${error.message}`);
    process.exitCode = 1;
  }
}

const isMain = () => {
  try { return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)); } catch { return false; }
};
if (isMain()) main(process.argv.slice(2));
