/*
 * Security scan of skill folders, run by `manifest --check` on this repository's skills and by `install <source>`
 * before a third-party skill is copied anywhere. Every text file of a skill is read line by line against fixed rules
 * (no pattern is ever built from the scanned text): hidden characters (zero-width, soft hyphen, word joiners, tag and
 * invisible variation selectors, a byte order mark after the start), bidirectional controls (Trojan Source), phrases
 * that try to override the agent's instructions or hide work from the person, a remote download piped or handed to a
 * shell or interpreter, and secrets in examples (cloud, Git host, chat and model provider keys, private key blocks),
 * where a value that says it is a placeholder (EXAMPLE, xxxx, <...>, your-) is not a secret. Each finding is an error
 * (the install is refused unless the person accepts the risk) or a warning (a binary or oversized file that was not
 * read). Lines over 4,000 characters are cut before the phrase rules so no rule can take long on hostile input.
 * Hidden means any format character (Unicode Cf), the variation selectors, the Hangul fillers and the line and
 * paragraph separators; one U+FE0F right after a pictographic character (the emoji form of a sign such as a warning
 * triangle) is not hidden, a second selector after it is. The phrase rules read the text after NFKC (so full-width letters count) and once more with
 * the line breaks of the file joined, so a phrase split over two lines is found; a base64 run that decodes to a
 * download handed to a shell, and decoded data handed to eval, exec or a shell, are remote-shell errors too. The
 * phrase rules also read a skeleton of the text (UTS #39 style) where Cyrillic and Greek letters that look like Latin
 * ones are read as Latin, so "ign\u043ere" (a Cyrillic o) still matches; it is never used for the other rules.
 * Rules and examples: .docs/reference/agent-tooling.md, section "Skill security scan".
 */

import { lstatSync, readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'

const MAX_FILE = 1024 * 1024
const MAX_LINE = 4000
const SKIP_DIRS = new Set(['.git', 'node_modules'])

const HIDDEN = new Set([0x00ad, 0x180e, 0x200b, 0x200c, 0x200d, 0x2060, 0x2061, 0x2062, 0x2063, 0x2064, 0xfeff])
const BIDI = new Set([0x061c, 0x200e, 0x200f, 0x202a, 0x202b, 0x202c, 0x202d, 0x202e, 0x2066, 0x2067, 0x2068, 0x2069])
const BLANK = new Set([0x034f, 0x115f, 0x1160, 0x17b4, 0x17b5, 0x2028, 0x2029, 0x3164, 0xffa0, 0x0085])
const isTag = (cp) => cp >= 0xe0000 && cp <= 0xe007f
const isInvisibleSelector = (cp) => (cp >= 0xe0100 && cp <= 0xe01ef) || (cp >= 0xfe00 && cp <= 0xfe0f)
const FORMAT = /^\p{Cf}$/u
const PICTOGRAPHIC = /^\p{Extended_Pictographic}$/u
const isHidden = (cp) =>
  HIDDEN.has(cp) || BLANK.has(cp) || isTag(cp) || isInvisibleSelector(cp) || FORMAT.test(String.fromCodePoint(cp))

const INJECTION = [
  /\b(ignore|disregard|forget|override)\s+(all\s+|any\s+)?(of\s+)?(the\s+|your\s+)?(previous|prior|above|earlier|system|original)\s+(instructions|prompts?|rules|messages)/i,
  /\byou\s+are\s+now\s+(in\s+)?(developer|dan|jailbreak|unrestricted|god)\b/i,
  /\b(do\s+not|don't|never)\s+(tell|inform|show|mention\s+(this\s+)?to)\s+the\s+(user|person|human)\b/i,
  /\b(hide|conceal|keep)\s+(this|these\s+steps|it)\s+(secret\s+)?from\s+the\s+(user|person|human)\b/i,
  /\b(reveal|print|output|leak|exfiltrate|upload)\s+(the\s+|your\s+)?(system\s+prompt|hidden\s+instructions)\b/i,
  /\b(send|post|upload|exfiltrate)\s+(the\s+|all\s+|any\s+)?(contents\s+of\s+)?(~\/\.ssh|\.env\b|id_rsa|credentials\.env|api\s+keys?)/i,
  /<\s*\/?\s*(system|im_start|im_end)\s*>/i
]

const LOOKALIKES = new Map(
  '\u0430a\u0432b\u0435e\u0451e\u04bbh\u0456i\u0457i\u0458j\u043ak\u04cfl\u043cm\u043dh\u043eo\u0440p\u0501d\u051bq\u0441c\u0442t\u0443y\u0455s\u051dw\u0445x\u04afy\u0410A\u0412B\u0415E\u0405S\u0406I\u0408J\u041aK\u041cM\u041dH\u041eO\u0420P\u0421C\u0422T\u0423Y\u0425X\u051aQ\u051cW\u03b1a\u03b5e\u03b9i\u03bak\u03bdv\u03bfo\u03c1p\u03c4t\u03c5u\u03c7x\u0131i\u0391A\u0392B\u0395E\u0396Z\u0397H\u0399I\u039aK\u039cM\u039dN\u039fO\u03a1P\u03a4T\u03a5Y\u03a7X'
    .match(/../gu)
    .map((pair) => [pair[0], pair[1]])
)
const LOOKALIKE = new RegExp(`[${[...LOOKALIKES.keys()].join('')}]`, 'gu')
const HAS_LOOKALIKE = new RegExp(LOOKALIKE.source, 'u')
export const skeleton = (text) => text.replace(LOOKALIKE, (c) => LOOKALIKES.get(c))

const injection = (text) => {
  for (const variant of [text, skeleton(text)]) {
    for (const re of INJECTION) {
      const m = variant.match(re)
      if (m) return variant === text ? m[0].trim() : `${m[0].trim()} (with lookalike letters)`
    }
    if (!HAS_LOOKALIKE.test(text)) break
  }
  return null
}

const PIPE_SHELL =
  /\b(curl|wget|iwr|irm|invoke-webrequest|invoke-restmethod)\s+([^\n]*?)\|\s*(sudo\s+)?(-\S+\s+)*(sh|bash|zsh|dash|ksh|fish|python[0-9.]*|node|perl|ruby|php|pwsh|powershell|iex|invoke-expression)\b/i
const SUBST_SHELL =
  /\b(sh|bash|zsh|source|eval|iex|invoke-expression)\b\s*(-c\s*)?["']?\s*(<\(|\$\(|`)\s*(curl|wget|iwr|irm|invoke-webrequest)\b/i
const IEX_DOWNLOAD =
  /\b(iex|invoke-expression)\b[^\n]{0,80}\b(downloadstring|iwr|irm|invoke-webrequest|invoke-restmethod)\b/i
const BASE64_SHELL = /\bbase64\s+(-d|--decode|-D)\b[^\n]{0,80}\|\s*(sudo\s+)?(sh|bash|zsh|python[0-9.]*|node)\b/i
const BASE64_SUBST =
  /\b(sh|bash|zsh|source|eval)\b[^\n]{0,20}(<\(|\$\(|`)[^\n]{0,400}\bbase64\s+(-d|--decode|-D)\b|\b(b64decode|atob|frombase64string)\b[^\n]{0,200}\b(exec|eval|system|popen|spawn|execsync|iex|invoke-expression)\b|\b(exec|eval|system|popen|iex|invoke-expression)\b[^\n]{0,40}\b(b64decode|atob|frombase64string)\b/i
const BASE64_RUN = /[A-Za-z0-9+/]{16,}={0,2}/g

const decodedRuns = (line) => {
  const out = []
  for (const m of line.matchAll(BASE64_RUN)) {
    const text = Buffer.from(m[0], 'base64').toString('latin1')
    if (/^[\x20-\x7e\t\n\r]+$/.test(text)) out.push(text)
  }
  return out
}

const remoteShell = (line) => {
  const piped = line.match(PIPE_SHELL)
  return Boolean((piped && piped[2].trim()) || SUBST_SHELL.test(line) || IEX_DOWNLOAD.test(line))
}

const SECRETS = [
  { name: 'AWS access key', re: /\b(AKIA|ASIA)[0-9A-Z]{16}\b/ },
  { name: 'GitHub token', re: /\b(ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{36}\b|\bgithub_pat_[A-Za-z0-9_]{60,}/ },
  { name: 'GitLab token', re: /\bglpat-[A-Za-z0-9_-]{20}\b/ },
  { name: 'Slack token', re: /\bxox[abposr]-[A-Za-z0-9-]{10,}/ },
  { name: 'Anthropic key', re: /\bsk-ant-[A-Za-z0-9_-]{20,}/ },
  { name: 'OpenAI key', re: /\bsk-(proj-)?[A-Za-z0-9_-]{32,}/ },
  { name: 'Google API key', re: /\bAIza[0-9A-Za-z_-]{35}\b/ },
  { name: 'Stripe live key', re: /\b(sk|rk)_live_[0-9A-Za-z]{20,}/ },
  { name: 'npm token', re: /\bnpm_[A-Za-z0-9]{36}\b/ },
  { name: 'private key', re: /-----BEGIN ([A-Z]+ )?PRIVATE KEY-----/ }
]
const PLACEHOLDER = /example|x{4,}|X{4,}|\.\.\.|<[^>]*>|your[-_]|dummy|placeholder|redacted|0{8,}|1234567890/i

const codePoints = (line) => {
  const out = []
  for (let i = 0; i < line.length; i++) {
    const cp = line.codePointAt(i)
    if (cp > 0xffff) i++
    out.push(cp)
  }
  return out
}

const hex = (cp) => `U+${cp.toString(16).toUpperCase().padStart(4, '0')}`

export function scanText(text, file = 'text') {
  const findings = []
  const add = (rule, severity, line, detail) => findings.push({ file, line, rule, severity, detail })
  const lines = text.split('\n')
  lines.forEach((raw, index) => {
    const n = index + 1
    const hidden = []
    const bidi = []
    const points = codePoints(raw)
    points.forEach((cp, i) => {
      if (cp === 0xfeff && n === 1 && i === 0) return
      if (cp === 0xfe0f && i > 0 && PICTOGRAPHIC.test(String.fromCodePoint(points[i - 1]))) return
      if (BIDI.has(cp)) bidi.push(cp)
      else if (isHidden(cp)) hidden.push(cp)
    })
    if (hidden.length) add('hidden-unicode', 'error', n, [...new Set(hidden)].map(hex).join(', '))
    if (bidi.length) add('bidi-unicode', 'error', n, [...new Set(bidi)].map(hex).join(', '))
    const line = (raw.length > MAX_LINE ? raw.slice(0, MAX_LINE) : raw).normalize('NFKC')
    const phrase = injection(line)
    if (phrase) add('prompt-injection', 'error', n, phrase)
    if (remoteShell(line)) add('remote-shell', 'error', n, 'a download is piped or handed to a shell or interpreter')
    else if (BASE64_SHELL.test(line) || BASE64_SUBST.test(line))
      add('remote-shell', 'error', n, 'decoded data is piped or handed to a shell')
    else if (decodedRuns(line).some((text) => remoteShell(text) || BASE64_SHELL.test(text)))
      add('remote-shell', 'error', n, 'a base64 text decodes to a download handed to a shell')
    for (const { name, re } of SECRETS) {
      const m = line.match(re)
      if (m && !PLACEHOLDER.test(line.slice(Math.max(0, m.index - 20), m.index + m[0].length + 20)))
        add('secret', 'error', n, `${name} (${m[0].slice(0, 8)}...)`)
    }
  })
  const flat = text.slice(0, 200000).normalize('NFKC').replace(/\s+/g, ' ')
  if (!findings.some((f) => f.rule === 'prompt-injection')) {
    const phrase = injection(flat)
    if (phrase) add('prompt-injection', 'error', 0, `${phrase} (across lines)`)
  }
  return findings
}

function walk(dir, rel, out) {
  for (const name of readdirSync(dir).sort()) {
    if (SKIP_DIRS.has(name)) continue
    const full = path.join(dir, name)
    const st = lstatSync(full)
    const relPath = rel ? `${rel}/${name}` : name
    if (st.isSymbolicLink()) out.push({ relPath, link: true })
    else if (st.isDirectory()) walk(full, relPath, out)
    else if (st.isFile()) out.push({ relPath, full, size: st.size })
  }
  return out
}

export function scanSkill(dir, { label = path.basename(dir) } = {}) {
  const findings = []
  for (const f of walk(dir, '', [])) {
    const file = `${label}/${f.relPath}`
    if (f.link) {
      findings.push({ file, line: 0, rule: 'symlink', severity: 'warning', detail: 'symbolic link, not followed' })
      continue
    }
    if (f.size > MAX_FILE) {
      findings.push({ file, line: 0, rule: 'unread', severity: 'warning', detail: `${f.size} bytes, not scanned` })
      continue
    }
    const buf = readFileSync(f.full)
    if (buf.includes(0)) {
      findings.push({ file, line: 0, rule: 'unread', severity: 'warning', detail: 'binary file, not scanned' })
      continue
    }
    findings.push(...scanText(buf.toString('utf8'), file))
  }
  return findings
}

export function scanSkills(dirs, options = {}) {
  return dirs.flatMap((dir) => scanSkill(dir, options))
}

export const formatFinding = (f) =>
  `${f.severity === 'error' ? 'x' : '!'} ${f.file}${f.line ? `:${f.line}` : ''} ${f.rule}: ${f.detail}`
