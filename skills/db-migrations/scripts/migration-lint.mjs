#!/usr/bin/env node
/*
 * Flags risky schema changes in migrations (Django, Laravel, Prisma/raw SQL, Alembic, Flyway, Rails, knex):
 * locking index builds, NOT NULL without default, drops, renames, type changes, unvalidated FKs, backfills,
 * missing rollbacks. Heuristic: every hit is a question to check, not a verdict.
 * Usage: node migration-lint.mjs [files...] [--base origin/main] [--all] [--json]
 */

import { revArgs, runFile } from './launch.mjs';
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const MIGRATION = /(^|\/)migrations\/\d{4}_[^/]+\.py$|(^|\/)database\/migrations\/[^/]+\.php$|(^|\/)prisma\/migrations\/[^/]+\/migration\.sql$|(^|\/)(alembic|migrations)\/versions\/[^/]+\.py$|(^|\/)db\/migration\/[VU]\d+[^/]*\.sql$|(^|\/)db\/migrate\/\d+_[^/]+\.rb$|(^|\/)migrations\/\d{8,}[^/]*\.[jt]s$|(^|\/)migrations?\/[^/]+\.sql$/;

export function kindOf(file, text = '') {
  if (/\.sql$/.test(file)) return 'sql';
  if (/\.php$/.test(file)) return 'laravel';
  if (/\.rb$/.test(file)) return 'rails';
  if (/\.[jt]s$/.test(file)) return 'knex';
  if (/from alembic import op|op\.(add_column|create_table|alter_column)/.test(text)) return 'alembic';
  return 'django';
}

const RULES = [
  ['index-locks', 'high', ['sql'], /\bCREATE\s+(UNIQUE\s+)?INDEX\b(?![^;]*\bCONCURRENTLY\b)/i, 'CREATE INDEX locks writes on Postgres: use CREATE INDEX CONCURRENTLY (outside a transaction)'],
  ['index-locks', 'high', ['django'], /\b(AddIndex|AddConstraint)\(/, 'AddIndex/AddConstraint locks the table on Postgres: use AddIndexConcurrently (atomic = False)'],
  ['index-locks', 'medium', ['laravel'], /Schema::table\([\s\S]*?->(index|unique)\(/, 'index on an existing table: large tables lock (MySQL: check ALGORITHM=INPLACE; Postgres: raw CREATE INDEX CONCURRENTLY)'],
  ['index-locks', 'high', ['alembic'], /op\.create_index\((?![^)]*postgresql_concurrently\s*=\s*True)/, 'op.create_index without postgresql_concurrently=True locks writes'],
  ['index-locks', 'medium', ['rails'], /add_index\b(?![^\n]*algorithm:\s*:concurrently)/, 'add_index without algorithm: :concurrently (and disable_ddl_transaction!)'],
  ['not-null-no-default', 'high', ['sql'], /\bADD\s+(COLUMN\s+)?[\w"`]+\s+[\w()]+[^,;]*\bNOT\s+NULL\b(?![^,;]*\bDEFAULT\b)/i, 'adding a NOT NULL column without DEFAULT fails on existing rows or rewrites the table'],
  ['not-null-no-default', 'high', ['django'], /AddField\([\s\S]*?field=models\.\w+\((?![^)]*\b(null=True|default=))[^)]*\)/, 'AddField without null=True or default fails on existing rows (add nullable, backfill, then make NOT NULL)'],
  ['not-null-no-default', 'high', ['alembic'], /op\.add_column\([^)]*nullable\s*=\s*False(?![^)]*server_default)/, 'NOT NULL column without server_default'],
  ['set-not-null', 'medium', ['sql'], /ALTER\s+COLUMN\s+[\w"`]+\s+SET\s+NOT\s+NULL/i, 'SET NOT NULL scans the whole table under lock: add CHECK (col IS NOT NULL) NOT VALID, VALIDATE, then SET NOT NULL'],
  ['drop', 'high', ['sql'], /\bDROP\s+(COLUMN|TABLE)\b/i, 'destructive drop: deploy code that no longer uses it first (expand/contract), and keep a backup'],
  ['drop', 'high', ['django'], /\b(RemoveField|DeleteModel)\(/, 'destructive drop: remove code usage in an earlier release first'],
  ['drop', 'high', ['laravel'], /->dropColumn\(|Schema::drop(IfExists)?\(/, 'destructive drop: remove code usage in an earlier release first'],
  ['drop', 'high', ['alembic'], /op\.drop_(column|table)\(/, 'destructive drop: remove code usage in an earlier release first'],
  ['drop', 'high', ['rails', 'knex'], /\b(remove_column|drop_table|dropColumn|dropTable)\b/, 'destructive drop: remove code usage in an earlier release first'],
  ['rename', 'high', ['sql'], /\bRENAME\s+(COLUMN|TO)\b/i, 'rename breaks the running app version: add new column, dual-write, backfill, switch reads, drop old'],
  ['rename', 'high', ['django'], /\b(RenameField|RenameModel)\(/, 'rename breaks the running app version during deploy: use expand/contract'],
  ['rename', 'high', ['laravel'], /->renameColumn\(|Schema::rename\(/, 'rename breaks the running app version during deploy: use expand/contract'],
  ['rename', 'high', ['alembic', 'rails', 'knex'], /new_column_name\s*=|rename_column|renameColumn/, 'rename breaks the running app version during deploy: use expand/contract'],
  ['type-change', 'medium', ['sql'], /ALTER\s+COLUMN\s+[\w"`]+\s+(SET\s+DATA\s+)?TYPE\b|MODIFY\s+COLUMN/i, 'type change may rewrite the table under an exclusive lock'],
  ['type-change', 'medium', ['django'], /\bAlterField\(/, 'AlterField may rewrite or lock the table (check the generated SQL: python manage.py sqlmigrate)'],
  ['type-change', 'medium', ['laravel'], /->change\(\)/, 'column change may rewrite or lock the table'],
  ['type-change', 'medium', ['alembic'], /op\.alter_column\([^)]*type_\s*=/, 'type change may rewrite or lock the table'],
  ['fk-validate', 'medium', ['sql'], /ADD\s+CONSTRAINT[^;]*FOREIGN\s+KEY(?![^;]*NOT\s+VALID)/i, 'adding a FOREIGN KEY validates all rows under lock: ADD ... NOT VALID, then VALIDATE CONSTRAINT separately'],
  ['fk-validate', 'low', ['laravel'], /Schema::table\([\s\S]*?(->foreign\(|->constrained\()/, 'foreign key on an existing table validates every row; check table size'],
  ['backfill', 'medium', ['django'], /\bRunPython\(/, 'data migration: batch large backfills, keep them out of schema migrations, make them idempotent'],
  ['backfill', 'medium', ['laravel'], /DB::(table|statement|update)\(|::query\(\)->update\(/, 'data change inside a migration: batch it (chunkById) and keep it idempotent'],
  ['backfill', 'medium', ['sql', 'alembic'], /\bUPDATE\s+[\w"`.]+\s+SET\b|op\.execute\(\s*["']UPDATE/i, 'UPDATE in a migration touches every row in one transaction: batch it'],
  ['irreversible', 'low', ['django'], /RunPython\((?![^)]*reverse_code)[^)]*\)/, 'RunPython without reverse_code cannot be rolled back (add migrations.RunPython.noop if intended)'],
  ['irreversible', 'low', ['alembic'], /def downgrade\(\)[^:]*:\s*\n\s+pass\b/, 'empty downgrade(): the migration cannot be rolled back'],
  ['irreversible', 'low', ['laravel'], /function\s+down\(\)\s*(:\s*void)?\s*\{\s*(\/\/[^\n]*\s*)?\}/, 'empty down(): the migration cannot be rolled back']
];

export function lint(file, text) {
  const kind = kindOf(file, text);
  const findings = [];
  const rollback = text.search(kind === 'alembic' ? /def downgrade\(/ : kind === 'laravel' ? /function\s+down\(/ : /$^/);
  const inRollback = (index) => rollback >= 0 && index > rollback;
  for (const [rule, severity, kinds, re, message] of RULES) {
    if (!kinds.includes(kind)) continue;
    const global = new RegExp(re.source, re.flags.includes('g') ? re.flags : `${re.flags}g`);
    for (const m of text.matchAll(global)) {
      if (rule !== 'irreversible' && inRollback(m.index)) continue;
      const line = text.slice(0, m.index).split('\n').length;
      if (!findings.some((f) => f.rule === rule && f.line === line)) findings.push({ file, line, kind, rule, severity, message });
    }
  }
  if (kind === 'laravel' && /function\s+up\(/.test(text) && !/function\s+down\(/.test(text)) findings.push({ file, line: 1, kind, rule: 'irreversible', severity: 'low', message: 'no down() method' });
  return findings;
}

const revs = (list, command) => {
  try { return revArgs(list, { command }); } catch (error) { console.error(`migration-lint: ${error.message}`); process.exit(2); }
};

function main(argv) {
  const git = (args) => {
    try { return runFile('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(); } catch { return ''; }
  };
  const root = git(['rev-parse', '--show-toplevel']) || process.cwd();
  let files = argv.filter((a, i) => !a.startsWith('--') && argv[i - 1] !== '--base').map((f) => path.relative(root, path.resolve(f)).replace(/\\/g, '/'));
  if (!files.length) {
    let base = argv.includes('--base') ? argv[argv.indexOf('--base') + 1] : '';
    if (!base) base = ['origin/main', 'origin/master', 'origin/develop', 'main', 'master'].find((b) => git(['rev-parse', '--verify', '--quiet', b])) || '';
    const all = git(['ls-files', '--cached', '--others', '--exclude-standard']).split('\n');
    const changed = argv.includes('--all') ? all : [...(base ? git(['diff', '--name-only', ...revs([`${base}...HEAD`]), '--']).split('\n') : []), ...git(['diff', '--name-only', 'HEAD']).split('\n'), ...git(['ls-files', '--others', '--exclude-standard']).split('\n')];
    files = [...new Set(changed)].filter((f) => f && MIGRATION.test(f));
  }
  const findings = files.filter((f) => existsSync(path.join(root, f))).flatMap((f) => lint(f, readFileSync(path.join(root, f), 'utf8')));
  if (argv.includes('--json')) {
    console.log(JSON.stringify({ files, findings }, null, 2));
  } else {
    console.log(`migration-lint: ${files.length} migration file(s), ${findings.length} finding(s)${files.length ? '' : ' (no changed migrations; pass files or --all)'}`);
    const order = { high: 0, medium: 1, low: 2 };
    for (const f of findings.sort((a, b) => order[a.severity] - order[b.severity])) console.log(`${f.severity.padEnd(6)} ${f.file}:${f.line}  ${f.rule}  ${f.message}`);
  }
  process.exitCode = findings.some((f) => f.severity === 'high') ? 1 : 0;
}

const isMain = () => {
  try { return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)); } catch { return false; }
};
if (isMain()) main(process.argv.slice(2));
