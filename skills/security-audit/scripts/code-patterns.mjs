#!/usr/bin/env node
/*
 * Finds the lines worth reading in a security audit, so the agent does not grep by hand: injection, output written
 * without escaping, unsafe deserialization, path and URL taken from a request, redirects, weak randomness and hashing
 * for secrets, checks switched off, permissive settings, new routes with no access check nearby. Each rule names its
 * CWE and the languages it reads. `tainted` marks a hit whose own line also names request data; the rest need a look
 * at where the value comes from. A hit is a place to read, never a finding by itself: rate it with
 * reference/triage.md after following the data. Test and documentation files are left out unless they are named.
 * Usage: node code-patterns.mjs [files or folders...] [--all] [--base <ref>] [--json]   (default: the changed lines)
 *        exit 0 no hit, 1 hits to read, or a code file or submodule it could not, 2 usage or a git error
 */
import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { codeOf, json, readArgs, shown, targetsOf, unreadNote } from './diff-lines.mjs';

const LANG = { js: /\.(?:[cm]?[jt]sx?|vue|svelte|astro)$/, py: /\.py$/, php: /\.php$/, rb: /\.(?:rb|erb)$/, java: /\.(?:java|kt)$/, cs: /\.cs$/, go: /\.go$/, html: /\.(?:html?|twig|vue|svelte|ejs|hbs|erb)$|\.blade\.php$/, conf: /\.(?:ya?ml|toml|ini|conf|json)$|(^|\/)\.env\.[\w.]+$|settings[^/]*\.py$/ };
const isCode = (file) => Object.entries(LANG).some(([lang, re]) => lang !== 'conf' && re.test(file));
const LEFT_OUT = /(^|\/)(?:tests?|specs?|__tests__|e2e|fixtures?|docs?|\.docs|examples?)\/|[._-](?:test|spec)\.[a-z]+$|(^|\/)test_[^/]+\.py$|_test\.go$|\.(?:md|mdx|lock|map)$|\.min\.js$|(^|\/)package-lock\.json$/;
const TAINT = /\breq(?:uest)?\s?\.(?:body|query|params|headers|cookies|url|input|get|GET|POST|args|form|json|data|files)|\$_(?:GET|POST|REQUEST|COOKIE|FILES|SERVER)|\$request\b|\bparams\[|\bctx\.(?:query|params|request)|searchParams|\bevent\.(?:body|queryStringParameters)|\bgetParameter\(|\br\.(?:URL|FormValue|PostForm)/;

export const RULES = [
  ['sql-injection', 'CWE-89', 'high', ['js', 'java', 'cs', 'go'], /(?:\b(?:query|execute|exec|raw|prepare|createQuery|createNativeQuery|Query|QueryRow|Exec|ExecuteSqlRaw|FromSqlRaw)\w{0,10}\(\s?[`"']\s?(?:SELECT|INSERT|UPDATE|DELETE|WITH)\b[^\n]{0,600}(?:\$\{|["']\s?\+|Sprintf))|\$queryRawUnsafe\(|\$executeRawUnsafe\(|fmt\.Sprintf\(\s?["`](?:SELECT|INSERT|UPDATE|DELETE)/i, 'SQL built from text: bind the values as parameters'],
  ['sql-injection', 'CWE-89', 'high', ['py'], /\.(?:execute|executemany|raw|text)\(\s?(?:f["']|["'][^"']{0,600}["']\s?(?:%|\.format\(|\+))/, 'SQL built from text: pass the values as the second argument'],
  ['sql-injection', 'CWE-89', 'high', ['php', 'rb'], /(?:->query|mysqli_query|pg_query|DB::(?:raw|select|statement)|whereRaw|orderByRaw|selectRaw|havingRaw|find_by_sql|\.where)\(\s?"[^"]{0,600}(?:\$\w|\{\$|#\{)|(?:->query|DB::raw|whereRaw|orderByRaw|selectRaw)\([^)]{0,300}['"]\s?\.\s?\$/, 'SQL built from text: use bindings'],
  ['nosql-injection', 'CWE-943', 'medium', ['js'], /\$where\b|\.(?:find|findOne|updateOne|deleteOne|deleteMany)\(\s?req\.(?:body|query)/, 'the request chooses the query: pick and type-check the fields'],
  ['command-injection', 'CWE-78', 'high', ['js', 'py', 'php', 'rb', 'java', 'go'], /\bexec(?:Sync)?\(\s?(?:`[^`]{0,400}\$\{|["'][^"']{0,400}["']\s?\+)|\bshell:\s?true|\bshell\s?=\s?True|\bos\.(?:system|popen)\(|\b(?:shell_exec|passthru|proc_open|popen)\(\s?[^)'"]{0,200}\$|Runtime\.getRuntime\(\)\.exec\(|exec\.Command\(\s?"(?:sh|bash)"/, 'a shell reads the text: start the program with an argument list'],
  ['code-injection', 'CWE-94', 'high', ['js', 'py', 'php', 'rb'], /(?:^|[^\w.$>])eval\(|\bnew Function\(|\bvm\.runIn\w+\(|(?:^|[^\w.])exec\(\s?(?:compile|request|f["'])|\bcreate_function\(|\binstance_eval\b/, 'text runs as code: parse it, or map it to known actions'],
  ['template-injection', 'CWE-1336', 'high', ['py', 'php', 'js'], /render_template_string\(|createTemplate\(|\bTemplate\(\s?request|from_string\(/, 'the template itself comes from a value: only the data may'],
  ['xss', 'CWE-79', 'high', ['js', 'html'], /\.(?:innerHTML|outerHTML)\s?\+?=(?!=)|insertAdjacentHTML\(|document\.write(?:ln)?\(|dangerouslySetInnerHTML|\bv-html=|\{@html |set:html=|\$sce\.trustAsHtml|bypassSecurityTrust/, 'markup from a value: write text, or sanitise with a maintained library'],
  ['xss', 'CWE-79', 'high', ['php', 'html', 'py', 'rb'], /\{!!|\|\s?(?:raw|safe)\b|\bmark_safe\(|\becho\s[^;]{0,200}\$_(?:GET|POST|REQUEST|COOKIE)|\.html_safe\b|<%==|\{\{\{/, 'printed without escaping: use the escaping form of the template'],
  ['deserialization', 'CWE-502', 'high', ['py', 'php', 'rb', 'java', 'cs', 'js'], /\bpickle\.loads?\(|\byaml\.(?:load|unsafe_load)\((?![^\n]{0,300}Safe)|\bunserialize\((?![^\n]{0,300}allowed_classes)|\bMarshal\.load|new ObjectInputStream\(|\bBinaryFormatter\b|\bnode-serialize\b|\bjsonpickle\.decode\(/, 'the data chooses which objects are built: use JSON and a schema'],
  ['path-traversal', 'CWE-22', 'high', ['js', 'py', 'php', 'rb', 'java', 'go'], /\b(?:readFile\w*|createReadStream|sendFile|unlink\w*|writeFile\w*|path\.(?:join|resolve)|open|send_file|file_get_contents|fopen|readfile|include|require|File\.(?:read|open)|os\.(?:Open|ReadFile)|new File)\(?\s?[^;\n]{0,200}(?:\breq(?:uest)?\s?\.(?:body|query|params|args|form|GET|POST|files)|\$_(?:GET|POST|REQUEST|FILES)|\$request\b|\bparams\[|FormValue)/, 'the request names the file: resolve it and check that it stays in the folder'],
  ['ssrf', 'CWE-918', 'high', ['js', 'py', 'php', 'rb', 'java', 'go'], /\b(?:fetch|axios(?:\.\w+)?|got|request|requests\.\w+|httpx\.\w+|urlopen|curl_init|file_get_contents|Http::\w+|http\.(?:Get|Post)|URI\.open|Net::HTTP\.\w+)\(\s?[^;\n]{0,120}(?:\breq(?:uest)?\s?\.(?:body|query|params|args|GET|POST|input|json)|\$_(?:GET|POST|REQUEST)|\$request\b|\bparams\[|FormValue)/, 'the request names the address: allow known hosts, refuse private ranges after resolving'],
  ['open-redirect', 'CWE-601', 'medium', ['js', 'py', 'php', 'rb', 'java', 'go'], /\b(?:redirect|sendRedirect|redirect_to|Redirect::to|http\.Redirect)\(?[^;\n]{0,120}(?:\breq(?:uest)?\s?\.(?:body|query|params|args|GET|input)|\$_(?:GET|POST|REQUEST)|\$request\b|\bparams\[|searchParams)|header\(\s?["']Location: ["']?\s?\.\s?\$/, 'the request names the target: allow only own paths'],
  ['mass-assignment', 'CWE-915', 'medium', ['js', 'php', 'rb', 'py'], /\.(?:create|update|insert|save|fill|forceFill|assign)\w*\(\s?(?:\{\s?\.\.\.)?(?:req\.body|\$request->all\(\)|request\.(?:data|json)|params\[)|\$guarded\s?=\s?\[\s?\]|params\.permit!|Object\.assign\(\s?\w{1,40},\s?req\.body/, 'the request sets every field, also role and owner: list the allowed ones'],
  ['jwt-unchecked', 'CWE-347', 'high', ['js', 'py', 'php', 'java', 'go'], /\bjwt\.decode\(|["']?algorithms?["']?\s?[:=]\s?\[?\s?["']none["']|verify_signature["']?\s?:\s?False|ParseUnverified\(/i, 'the token is read without checking its signature'],
  ['weak-random', 'CWE-330', 'high', ['js', 'py', 'php', 'java', 'go', 'rb'], /(?:token|secret|password|otp|nonce|session|reset|invite|api_?key|salt)\w{0,30}["']?\s?[:=][^=;\n]{0,120}(?:Math\.random|\brandom\.(?:rand|choice)|\bmt_rand\(|(?:^|[^_])\brand\(|new Random\(|uniqid\()/i, 'guessable: use the cryptographic source of the platform'],
  ['weak-hash', 'CWE-916', 'high', ['js', 'py', 'php', 'java', 'go', 'rb', 'cs'], /(?:md5|sha1|sha256)\w{0,10}["']?\)?[^;\n]{0,80}(?:passw|pwd)|(?:passw|pwd)\w{0,30}[^;\n]{0,80}(?:\bmd5|\bsha1|\bsha256|createHash\()/i, 'a fast hash for a password: use argon2id, scrypt or bcrypt'],
  ['tls-off', 'CWE-295', 'high', ['js', 'py', 'php', 'java', 'go', 'rb', 'cs', 'conf'], /rejectUnauthorized["']?\s?:\s?false|NODE_TLS_REJECT_UNAUTHORIZED\W{1,4}0|\bverify\s?=\s?False|CURLOPT_SSL_VERIFYPEER\W{1,6}(?:false|0)|InsecureSkipVerify:\s?true|VERIFY_NONE|withoutVerifying\(\)/, 'any server is trusted: add the missing CA certificate instead'],
  ['cors-open', 'CWE-942', 'medium', ['js', 'py', 'php', 'java', 'go', 'conf'], /Access-Control-Allow-Origin["']?\W{1,6}\*|origin:\s?(?:true|["']\*["'])|CORS_(?:ALLOW_ALL_ORIGINS|ORIGIN_ALLOW_ALL)\s?=\s?True|allow_origins\s?=\s?\[\s?["']\*/, 'every site may call it: list the origins, above all with credentials'],
  ['csrf-off', 'CWE-352', 'medium', ['py', 'php', 'java', 'rb', 'js'], /@csrf_exempt|csrf\(\)\.disable\(\)|csrf\s?=>\s?csrf\.disable|skip_before_action :verify_authenticity_token|withoutMiddleware\([^)]{0,80}Csrf/i, 'fine for a token API, not for a cookie session: check which this is'],
  ['debug-on', 'CWE-489', 'medium', ['py', 'conf', 'php'], /^\s*DEBUG\s?=\s?True\b|^\s*APP_DEBUG\s?=\s?true\b|display_errors\W{1,4}(?:1|on)\b|\bapp\.run\([^)]{0,80}debug\s?=\s?True/i, 'errors show the inside to visitors: only outside production'],
  ['cookie-flags', 'CWE-1004', 'medium', ['js', 'py', 'php', 'java', 'conf'], /httpOnly["']?\s?:\s?false|(?:SESSION|CSRF)_COOKIE_SECURE\s?=\s?False|SESSION_COOKIE_HTTPONLY\s?=\s?False|sameSite["']?\s?:\s?["']none["']/i, 'a session cookie needs HttpOnly, Secure and SameSite'],
  ['prototype-pollution', 'CWE-1321', 'medium', ['js'], /\b(?:merge|extend|defaultsDeep|setWith|set)\([^;\n]{0,80}(?:JSON\.parse|req\.(?:body|query))|\[\s?(?:key|k|prop|name)\s?\]\s?\[\s?(?:key|k|prop|name)\d?\s?\]\s?=/, 'a key called __proto__ changes every object: refuse it, or use a Map']
];
const ROUTE = /\b(?:app|router|server|api|fastify)\.(?:post|put|patch|delete)\(\s?["'`]|Route::(?:post|put|patch|delete)\(|@(?:Post|Put|Patch|Delete)Mapping\b|@\w{1,30}\.(?:post|put|patch|delete)\(/i;
const ACCESS = /auth|guard|protect|require|permission|policy|authori[sz]e|middleware|can\(|role|session|token|signature|PreAuthorize|Secured|Depends\(|login|webhook/i;

function excerpt(raw, at) {
  const from = at > 100 ? at - 40 : 0;
  return `${from ? '...' : ''}${raw.slice(from).replace(/\t/g, ' ').trim().slice(0, 140)}`;
}

export function scan(target) {
  const { file, lines, text } = target;
  const langs = Object.keys(LANG).filter((k) => LANG[k].test(file));
  const all = text.split(/\r?\n/);
  const hits = [];
  const known = new Map();
  const add = (hit) => { hits.push(hit); known.set(`${hit.line} ${hit.rule}`, hit); };
  for (const row of lines) {
    const { line } = row;
    const raw = codeOf(row, file, all);
    if (!raw.trim()) continue;
    for (const [rule, cwe, severity, on, re, message] of RULES) {
      if (!on.some((l) => langs.includes(l)) || !re.test(raw)) continue;
      const seen = known.get(`${line} ${rule}`);
      if (seen) { seen.tainted ||= TAINT.test(raw); continue; }
      add({ file, line, rule, cwe, severity, tainted: TAINT.test(raw), message, source: excerpt(raw, raw.search(re)) });
    }
    if (ROUTE.test(raw) && !langs.includes('conf')) {
      const near = all.slice(Math.max(0, line - 4), line + 6).join('\n').slice(0, 6000);
      if (!ACCESS.test(near) && !known.has(`${line} route-without-check`)) add({ file, line, rule: 'route-without-check', cwe: 'CWE-862', severity: 'medium', tainted: true, message: 'a writing route with no access check in sight: is it applied to the whole group?', source: excerpt(raw, raw.search(ROUTE)) });
    }
  }
  return hits;
}

const ORDER = { high: 0, medium: 1, low: 2 };

export function format({ mode, base, files, hits }) {
  const lines = [`code-patterns: ${files} file(s) [${mode === 'diff' ? `changed against ${base}` : mode}], ${hits.length} place(s) to read, ${hits.filter((h) => h.tainted).length} with request data on the line`];
  const by = new Map();
  for (const h of hits) by.set(h.rule, [...(by.get(h.rule) || []), h]);
  for (const [rule, list] of by) {
    lines.push(`${rule} (${list[0].cwe}, ${list[0].severity}): ${list[0].message}`);
    for (const h of list.slice(0, 10)) lines.push(`  ${h.tainted ? '!' : ' '} ${h.file}:${h.line}  ${h.source}`);
    if (list.length > 10) lines.push(`    ... ${list.length - 10} more (--json lists all)`);
  }
  return lines.map(shown).join('\n');
}

function main(argv) {
  let opts;
  let picked;
  try {
    opts = readArgs(argv, ['base']);
    if (opts.help) throw new Error('usage: code-patterns.mjs [files or folders...] [--all] [--base <ref>] [--json]');
    const named = new Set(opts._);
    picked = targetsOf({ paths: opts._, all: opts.all, base: opts.base, keep: (f) => Object.values(LANG).some((re) => re.test(f)) && (named.has(f) || !LEFT_OUT.test(f)) });
  } catch (error) { console.error(error.message); return 2; }
  if (picked.unread.length || picked.left) console.error(unreadNote(picked.unread, picked.left));
  const hits = picked.targets.flatMap(scan).sort((a, b) => Number(b.tainted) - Number(a.tainted) || ORDER[a.severity] - ORDER[b.severity] || a.file.localeCompare(b.file) || a.line - b.line);
  const result = { mode: picked.mode, base: picked.base, files: picked.targets.length, unread: picked.unread, hits };
  console.log(opts.json ? json(result) : format(result));
  return hits.length || picked.links.length || picked.unread.some(isCode) ? 1 : 0;
}

const isMain = () => {
  try { return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)); } catch { return false; }
};
if (isMain()) process.exitCode = main(process.argv.slice(2));
