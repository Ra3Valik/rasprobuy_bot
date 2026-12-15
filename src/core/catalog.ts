import type { DB } from '../db.ts'
import { AppError } from './errors.ts'

const PAGE = 20
const SORT_KEY = { new: 'updated_at', popular: 'votes' } as const

export type CatalogQuery = { q?: string; sort?: 'new' | 'popular'; cursor?: string }

// Открытые и не скрытые модератором списки. Пагинация курсором "<ключ сортировки>.<id>".
export function catalog(db: DB, { q = '', sort = 'new', cursor }: CatalogQuery) {
  const key = SORT_KEY[sort]
  let [k, id] = [Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER]
  if (cursor) {
    ;[k, id] = cursor.split('.').map(Number)
    if (!Number.isSafeInteger(k) || !Number.isSafeInteger(id)) throw new AppError(400, 'bad_cursor')
  }
  const like = `%${q.trim().toLowerCase().replace(/[\\%_]/g, '\\$&')}%`
  // ponytail: votes считается на лету по всем открытым спискам; при тысячах списков — денормализовать в lists
  const rows = db
    .prepare(
      `WITH c AS (
         SELECT l.id, l.public_id, l.title, l.description, l.updated_at, u.first_name owner_name,
           (SELECT COUNT(*) FROM items i WHERE i.list_id = l.id) items,
           (SELECT COUNT(*) FROM ratings r JOIN items i ON i.id = r.item_id WHERE i.list_id = l.id) votes
         FROM lists l JOIN users u ON u.id = l.owner_id
         WHERE l.visibility = 'public' AND l.is_hidden = 0 AND u.is_banned = 0
           AND (ulower(l.title) LIKE ? ESCAPE '\\' OR ulower(u.first_name) LIKE ? ESCAPE '\\')
       )
       SELECT * FROM c WHERE ${key} < ? OR (${key} = ? AND id < ?)
       ORDER BY ${key} DESC, id DESC LIMIT ?`,
    )
    .all(like, like, k, k, id, PAGE + 1) as { id: number; updated_at: number; votes: number }[]
  const page = rows.slice(0, PAGE)
  const last = page.at(-1)
  return {
    lists: page.map(({ id, ...r }) => r),
    next: rows.length > PAGE && last ? `${last[key]}.${last.id}` : null,
  }
}
