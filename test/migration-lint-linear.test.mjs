/*
 * The migration linter reports the same schema changes as before while reading Python migrations in linear time.
 */
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { lint, kindOf } from '../skills/db-migrations/scripts/migration-lint.mjs'

const RULES = [
  [
    'index-locks',
    'high',
    ['sql'],
    /\bCREATE\s+(UNIQUE\s+)?INDEX\b(?![^;]*\bCONCURRENTLY\b)/i,
    'CREATE INDEX locks writes on Postgres: use CREATE INDEX CONCURRENTLY (outside a transaction)'
  ],
  [
    'index-locks',
    'high',
    ['django'],
    /\b(AddIndex|AddConstraint)\(/,
    'AddIndex/AddConstraint locks the table on Postgres: use AddIndexConcurrently (atomic = False)'
  ],
  [
    'index-locks',
    'medium',
    ['laravel'],
    /Schema::table\([\s\S]*?->(index|unique)\(/,
    'index on an existing table: large tables lock (MySQL: check ALGORITHM=INPLACE; Postgres: raw CREATE INDEX CONCURRENTLY)'
  ],
  [
    'index-locks',
    'high',
    ['alembic'],
    /op\.create_index\((?![^)]*postgresql_concurrently\s*=\s*True)/,
    'op.create_index without postgresql_concurrently=True locks writes'
  ],
  [
    'index-locks',
    'medium',
    ['rails'],
    /add_index\b(?![^\n]*algorithm:\s*:concurrently)/,
    'add_index without algorithm: :concurrently (and disable_ddl_transaction!)'
  ],
  [
    'not-null-no-default',
    'high',
    ['sql'],
    /\bADD\s+(COLUMN\s+)?[\w"`]+\s+[\w()]+[^,;]*\bNOT\s+NULL\b(?![^,;]*\bDEFAULT\b)/i,
    'adding a NOT NULL column without DEFAULT fails on existing rows or rewrites the table'
  ],
  [
    'not-null-no-default',
    'high',
    ['django'],
    /AddField\([\s\S]*?field=models\.\w+\((?![^)]*\b(null=True|default=))[^)]*\)/,
    'AddField without null=True or default fails on existing rows (add nullable, backfill, then make NOT NULL)'
  ],
  [
    'not-null-no-default',
    'high',
    ['alembic'],
    /op\.add_column\([^)]*nullable\s*=\s*False(?![^)]*server_default)/,
    'NOT NULL column without server_default'
  ],
  [
    'set-not-null',
    'medium',
    ['sql'],
    /ALTER\s+COLUMN\s+[\w"`]+\s+SET\s+NOT\s+NULL/i,
    'SET NOT NULL scans the whole table under lock: add CHECK (col IS NOT NULL) NOT VALID, VALIDATE, then SET NOT NULL'
  ],
  [
    'drop',
    'high',
    ['sql'],
    /\bDROP\s+(COLUMN|TABLE)\b/i,
    'destructive drop: deploy code that no longer uses it first (expand/contract), and keep a backup'
  ],
  [
    'drop',
    'high',
    ['django'],
    /\b(RemoveField|DeleteModel)\(/,
    'destructive drop: remove code usage in an earlier release first'
  ],
  [
    'drop',
    'high',
    ['laravel'],
    /->dropColumn\(|Schema::drop(IfExists)?\(/,
    'destructive drop: remove code usage in an earlier release first'
  ],
  [
    'drop',
    'high',
    ['alembic'],
    /op\.drop_(column|table)\(/,
    'destructive drop: remove code usage in an earlier release first'
  ],
  [
    'drop',
    'high',
    ['rails', 'knex'],
    /\b(remove_column|drop_table|dropColumn|dropTable)\b/,
    'destructive drop: remove code usage in an earlier release first'
  ],
  [
    'rename',
    'high',
    ['sql'],
    /\bRENAME\s+(COLUMN|TO)\b/i,
    'rename breaks the running app version: add new column, dual-write, backfill, switch reads, drop old'
  ],
  [
    'rename',
    'high',
    ['django'],
    /\b(RenameField|RenameModel)\(/,
    'rename breaks the running app version during deploy: use expand/contract'
  ],
  [
    'rename',
    'high',
    ['laravel'],
    /->renameColumn\(|Schema::rename\(/,
    'rename breaks the running app version during deploy: use expand/contract'
  ],
  [
    'rename',
    'high',
    ['alembic', 'rails', 'knex'],
    /new_column_name\s*=|rename_column|renameColumn/,
    'rename breaks the running app version during deploy: use expand/contract'
  ],
  [
    'type-change',
    'medium',
    ['sql'],
    /ALTER\s+COLUMN\s+[\w"`]+\s+(SET\s+DATA\s+)?TYPE\b|MODIFY\s+COLUMN/i,
    'type change may rewrite the table under an exclusive lock'
  ],
  [
    'type-change',
    'medium',
    ['django'],
    /\bAlterField\(/,
    'AlterField may rewrite or lock the table (check the generated SQL: python manage.py sqlmigrate)'
  ],
  ['type-change', 'medium', ['laravel'], /->change\(\)/, 'column change may rewrite or lock the table'],
  [
    'type-change',
    'medium',
    ['alembic'],
    /op\.alter_column\([^)]*type_\s*=/,
    'type change may rewrite or lock the table'
  ],
  [
    'fk-validate',
    'medium',
    ['sql'],
    /ADD\s+CONSTRAINT[^;]*FOREIGN\s+KEY(?![^;]*NOT\s+VALID)/i,
    'adding a FOREIGN KEY validates all rows under lock: ADD ... NOT VALID, then VALIDATE CONSTRAINT separately'
  ],
  [
    'fk-validate',
    'low',
    ['laravel'],
    /Schema::table\([\s\S]*?(->foreign\(|->constrained\()/,
    'foreign key on an existing table validates every row; check table size'
  ],
  [
    'backfill',
    'medium',
    ['django'],
    /\bRunPython\(/,
    'data migration: batch large backfills, keep them out of schema migrations, make them idempotent'
  ],
  [
    'backfill',
    'medium',
    ['laravel'],
    /DB::(table|statement|update)\(|::query\(\)->update\(/,
    'data change inside a migration: batch it (chunkById) and keep it idempotent'
  ],
  [
    'backfill',
    'medium',
    ['sql', 'alembic'],
    /\bUPDATE\s+[\w"`.]+\s+SET\b|op\.execute\(\s*["']UPDATE/i,
    'UPDATE in a migration touches every row in one transaction: batch it'
  ],
  [
    'irreversible',
    'low',
    ['django'],
    /RunPython\((?![^)]*reverse_code)[^)]*\)/,
    'RunPython without reverse_code cannot be rolled back (add migrations.RunPython.noop if intended)'
  ],
  [
    'irreversible',
    'low',
    ['alembic'],
    /def downgrade\(\)[^:]*:\s*\n\s+pass\b/,
    'empty downgrade(): the migration cannot be rolled back'
  ],
  [
    'irreversible',
    'low',
    ['laravel'],
    /function\s+down\(\)\s*(:\s*void)?\s*\{\s*(\/\/[^\n]*\s*)?\}/,
    'empty down(): the migration cannot be rolled back'
  ]
]

const earlier = (file, text) => {
  const kind = kindOf(file, text)
  const findings = []
  const rollback = text.search(kind === 'alembic' ? /def downgrade\(/ : kind === 'laravel' ? /function\s+down\(/ : /$^/)
  for (const [rule, severity, kinds, re, message] of RULES) {
    if (!kinds.includes(kind)) continue
    for (const match of text.matchAll(new RegExp(re.source, `${re.flags}g`))) {
      if (rule !== 'irreversible' && rollback >= 0 && match.index > rollback) continue
      const line = text.slice(0, match.index).split('\n').length
      if (!findings.some((f) => f.rule === rule && f.line === line))
        findings.push({ file, line, kind, rule, severity, message })
    }
  }
  return findings
}

describe('linear migration checks', () => {
  it('reports the same findings as the earlier patterns', () => {
    const parts = [
      'op.add_column(',
      'op.alter_column(',
      'RunPython(',
      'nullable',
      'type_',
      '=',
      'False',
      'server_default',
      'reverse_code',
      'def downgrade()',
      ':',
      'pass',
      ')',
      '\n',
      ' ',
      '\r',
      'x'
    ]
    let seed = 147
    const random = (count) => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
      return seed % count
    }
    for (let count = 0; count < 3000; count += 1) {
      let text = ''
      const length = random(12)
      for (let index = 0; index < length; index += 1) text += parts[random(parts.length)]
      const files = count % 2 === 0 ? 'custom.py' : 'migrations/0001_initial.py'
      assert.deepEqual(lint(files, text), earlier(files, text), JSON.stringify(text))
      const alembic = `from alembic import op\n${text}`
      assert.deepEqual(lint('custom.py', alembic), earlier('custom.py', alembic), JSON.stringify(alembic))
    }
    for (const text of [
      'from alembic import op\nop.add_column("a", nullable=False)',
      'from alembic import op\nop.alter_column("a", type_=int)',
      'from alembic import op\ndef downgrade():\n    pass',
      'RunPython(reverse_code, RunPython(run))\n'
    ]) {
      const file = text.startsWith('RunPython') ? 'migrations/0001_initial.py' : 'custom.py'
      assert.ok(lint(file, text).length > 0)
      assert.deepEqual(lint(file, text), earlier(file, text))
    }
  })

  it('reads long migrations with repeated unfinished calls', () => {
    const started = Date.now()
    const alembic = `from alembic import op\n${'op.add_column(\nop.alter_column(\ndef downgrade()\n'.repeat(15000)}`
    assert.deepEqual(lint('custom.py', alembic), [])
    assert.deepEqual(
      lint('migrations/0001_initial.py', 'RunPython(\n'.repeat(30000)).filter((f) => f.rule === 'irreversible'),
      []
    )
    assert.equal(
      lint('custom.py', `from alembic import op\n${'op.alter_column(type_=int)\n'.repeat(10000)}`).length,
      10000
    )
    assert.ok(Date.now() - started < 1000)
  })
})
