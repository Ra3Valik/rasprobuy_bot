import { existsSync, readdirSync, rmSync } from 'node:fs'
import { dirname, join } from 'node:path'
import type { DB } from './db.ts'

const KEEP = 7
const NAME = /^rasprobuy-\d{4}-\d\d-\d\d\.db$/

// Копия базы раз в сутки рядом с ней: rasprobuy-<дата>.db, хранятся последние 7
export function backup(db: DB, dbPath: string, now = new Date()) {
  const dir = dirname(dbPath)
  const file = join(dir, `rasprobuy-${now.toISOString().slice(0, 10)}.db`)
  if (existsSync(file)) return false
  db.prepare('VACUUM INTO ?').run(file)
  const old = readdirSync(dir).filter(f => NAME.test(f)).sort().slice(0, -KEEP)
  for (const f of old) rmSync(join(dir, f))
  return true
}
