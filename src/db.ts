import { DatabaseSync } from 'node:sqlite'
import { mkdirSync, readdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

export type DB = DatabaseSync

// src/db.ts и dist/server.js лежат на одном уровне относительно migrations/
const MIGRATIONS = fileURLToPath(new URL('../migrations/', import.meta.url))

export function openDb(path: string): DB {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true })
  const db = new DatabaseSync(path)
  db.exec('PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000;')
  // встроенные lower() и LIKE без учёта регистра работают только для латиницы
  db.function('ulower', { deterministic: true }, s => (typeof s === 'string' ? s.toLowerCase() : s))
  migrate(db)
  return db
}

export function tx<T>(db: DB, fn: () => T): T {
  db.exec('BEGIN')
  try {
    const r = fn()
    db.exec('COMMIT')
    return r
  } catch (e) {
    db.exec('ROLLBACK')
    throw e
  }
}

function migrate(db: DB) {
  const { user_version } = db.prepare('PRAGMA user_version').get() as { user_version: number }
  const files = readdirSync(MIGRATIONS).filter(f => /^\d{4}_.+\.sql$/.test(f)).sort()
  for (const f of files) {
    const v = parseInt(f, 10)
    if (v <= user_version) continue
    tx(db, () => {
      db.exec(readFileSync(join(MIGRATIONS, f), 'utf8'))
      db.exec(`PRAGMA user_version = ${v}`)
    })
  }
}
