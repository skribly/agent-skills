/*
 * This file provides the HTTP client used by tracker integrations.
 * It handles timeouts, readable network errors, and safe request diagnostics.
 * Small HTTP client for tracker APIs: timeouts, readable errors, and credentials never sent to another host.
 */

export class TrackerError extends Error {
  constructor(message, status = 0) {
    super(message);
    this.name = 'TrackerError';
    this.status = status;
  }
}

const AUTH_HEADER = /^(authorization|private-token|x-redmine-api-key|cookie)$/i;
const CERT = new Set(['UNABLE_TO_GET_ISSUER_CERT_LOCALLY', 'UNABLE_TO_GET_ISSUER_CERT', 'SELF_SIGNED_CERT_IN_CHAIN', 'DEPTH_ZERO_SELF_SIGNED_CERT', 'UNABLE_TO_VERIFY_LEAF_SIGNATURE', 'CERT_HAS_EXPIRED', 'ERR_TLS_CERT_ALTNAME_INVALID']);

export function networkMessage(error, url, label) {
  const host = url.host;
  if (error?.name === 'TimeoutError' || error?.name === 'AbortError') return `${label}: ${host} did not answer in time. VPN on? Try again.`;
  const cause = error?.cause || {};
  const code = cause.code || cause.errors?.[0]?.code || error?.code || '';
  if (code === 'ENOTFOUND' || code === 'EAI_AGAIN') return `${label}: cannot resolve ${host}. Check the URL and VPN.`;
  if (CERT.has(code)) return `${label}: TLS problem with ${host} (${code}). A corporate proxy or VPN CA? Point NODE_EXTRA_CA_CERTS to its PEM file.`;
  if (/^(ECONNREFUSED|ECONNRESET|ETIMEDOUT|EHOSTUNREACH|ENETUNREACH|UND_ERR_)/.test(code)) return `${label}: no connection to ${host} (${code}). VPN on? URL and port right?`;
  return `${label}: request to ${host} failed (${code || cause.message || error?.message || 'unknown error'}).`;
}

const stripAuth = (headers) => Object.fromEntries(Object.entries(headers).filter(([key]) => !AUTH_HEADER.test(key)));

export async function request(url, { method = 'GET', headers = {}, body, label = 'tracker', asBuffer = false, timeoutMs = 30_000, fetchImpl = globalThis.fetch, hint = '' } = {}) {
  let target = new URL(url);
  const origin = target.origin;
  let sendHeaders = { Accept: asBuffer ? '*/*' : 'application/json', 'User-Agent': 'agent-skills', ...headers };
  let sendMethod = method;
  let sendBody = body;
  for (let hop = 0; hop < 6; hop++) {
    let response;
    try {
      response = await fetchImpl(target, { method: sendMethod, headers: sendHeaders, body: sendBody, redirect: 'manual', signal: AbortSignal.timeout(timeoutMs) });
    } catch (error) {
      throw new TrackerError(networkMessage(error, target, label));
    }
    const location = response.headers?.get?.('location');
    if (response.status >= 300 && response.status < 400 && location) {
      const next = new URL(location, target);
      if (next.origin !== origin) sendHeaders = stripAuth(sendHeaders);
      if (response.status === 303 || ((response.status === 301 || response.status === 302) && sendMethod === 'POST')) {
        sendMethod = 'GET';
        sendBody = undefined;
      }
      target = next;
      continue;
    }
    if (response.status === 401 || response.status === 403) {
      throw new TrackerError(`${label}: access denied (HTTP ${response.status}).${hint ? ` ${hint}` : ''}`, response.status);
    }
    if (response.status === 404) throw new TrackerError(`${label}: not found or no permission (HTTP 404): ${target.pathname}`, 404);
    if (!response.ok) {
      let detail = '';
      try { detail = (await response.text()).replace(/\s+/g, ' ').slice(0, 200); } catch {}
      throw new TrackerError(`${label}: HTTP ${response.status}${detail ? `: ${detail}` : ''}`, response.status);
    }
    if (asBuffer) return Buffer.from(await response.arrayBuffer());
    const text = await response.text();
    if (!text.trim()) return {};
    try {
      return JSON.parse(text);
    } catch {
      throw new TrackerError(`${label}: the response is not JSON (a login page or proxy?). Check the URL.`);
    }
  }
  throw new TrackerError(`${label}: too many redirects.`);
}
