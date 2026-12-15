import type { DB } from '../db.ts'
import type { TgUser } from '../auth.ts'

export type User = {
  id: number
  username: string | null
  first_name: string
  lang: 'ru' | 'en'
  notify: number
  is_banned: number
}

const RU = ['ru', 'uk', 'be', 'kk']

export function upsertUser(db: DB, u: TgUser, now = Math.floor(Date.now() / 1000)): User {
  const lang = !u.language_code || RU.includes(u.language_code) ? 'ru' : 'en'
  return db
    .prepare(
      `INSERT INTO users (id, username, first_name, lang, created_at, last_seen_at) VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET username = excluded.username, first_name = excluded.first_name, last_seen_at = excluded.last_seen_at
       RETURNING id, username, first_name, lang, notify, is_banned`,
    )
    .get(u.id, u.username ?? null, u.first_name, lang, now, now) as User
}
