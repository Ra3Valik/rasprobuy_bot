import type { DB } from '../db.ts'
import { tx } from '../db.ts'
import { dropImages } from './images.ts'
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

export const setLang = (db: DB, userId: number, lang: 'ru' | 'en') => db.prepare('UPDATE users SET lang = ? WHERE id = ?').run(lang, userId)

// «Удалить мои данные»: свои списки целиком, варианты в чужих списках, оценки, друзья, жалобы.
// Остальное удаляется каскадом вместе со строкой users.
export function deleteUser(db: DB, userId: number) {
  const images = db
    .prepare(
      `SELECT i.image_message_id m FROM items i JOIN lists l ON l.id = i.list_id
       WHERE (l.owner_id = ? OR i.created_by = ?) AND i.image_message_id IS NOT NULL`,
    )
    .all(userId, userId) as { m: number }[]
  tx(db, () => {
    db.prepare('DELETE FROM items WHERE created_by = ?').run(userId) // created_by без каскада
    db.prepare('DELETE FROM users WHERE id = ?').run(userId)
  })
  dropImages(images.map(r => r.m))
}
