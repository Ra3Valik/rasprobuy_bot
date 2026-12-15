import type { DB } from '../db.ts'
import { authorize, listByItem, type ListRow } from './access.ts'

export type Person = { id: number; first_name: string }

export type RatingInfo = {
  my: number | null
  avg: number | null
  count: number
  author?: number | null // открытый список: оценка владельца, в среднее не входит
  scores?: Record<number, number> // закрытый список: оценки участников по id
}

export function people(db: DB, list: ListRow): Person[] {
  return db
    .prepare(
      `SELECT id, first_name FROM users WHERE id = ?
       UNION ALL
       SELECT u.id, u.first_name FROM list_members m JOIN users u ON u.id = m.user_id
       WHERE m.list_id = ? AND m.status = 'active'`,
    )
    .all(list.owner_id, list.id) as Person[]
}

const round1 = (x: number) => Math.round(x * 10) / 10

// Оценки по правилам видимости для всех вариантов списка: itemId → RatingInfo
export function ratingsFor(db: DB, list: ListRow, userId: number): Map<number, RatingInfo> {
  const res = new Map<number, RatingInfo>()
  const get = (id: number) => res.get(id) ?? res.set(id, emptyRating(list)).get(id)!
  const ofList = 'FROM ratings r JOIN items i ON i.id = r.item_id WHERE i.list_id = ?'

  if (list.visibility === 'public') {
    const agg = db
      .prepare(`SELECT r.item_id, AVG(r.score) avg, COUNT(*) count ${ofList} AND r.user_id <> ? GROUP BY r.item_id`)
      .all(list.id, list.owner_id) as { item_id: number; avg: number; count: number }[]
    for (const a of agg) Object.assign(get(a.item_id), { avg: round1(a.avg), count: a.count })
    const own = db
      .prepare(`SELECT r.item_id, r.user_id, r.score ${ofList} AND r.user_id IN (?, ?)`)
      .all(list.id, list.owner_id, userId) as { item_id: number; user_id: number; score: number }[]
    for (const r of own) {
      if (r.user_id === list.owner_id) get(r.item_id).author = r.score
      if (r.user_id === userId) get(r.item_id).my = r.score
    }
    return res
  }

  const ids = new Set(people(db, list).map(p => p.id))
  const all = db.prepare(`SELECT r.item_id, r.user_id, r.score ${ofList}`).all(list.id) as {
    item_id: number
    user_id: number
    score: number
  }[]
  for (const r of all) {
    if (!ids.has(r.user_id)) continue // оценки бывших участников не показываем
    const info = get(r.item_id)
    ;(info.scores ??= {})[r.user_id] = r.score
    if (r.user_id === userId) info.my = r.score
  }
  for (const info of res.values()) {
    const s = Object.values(info.scores!)
    info.count = s.length
    info.avg = round1(s.reduce((a, b) => a + b, 0) / s.length)
  }
  return res
}

export const emptyRating = (list: ListRow): RatingInfo =>
  list.visibility === 'public' ? { my: null, avg: null, count: 0, author: null } : { my: null, avg: null, count: 0, scores: {} }

export const ratingOf = (db: DB, list: ListRow, userId: number, itemId: number) =>
  ratingsFor(db, list, userId).get(itemId) ?? emptyRating(list)

export function setRating(db: DB, itemId: number, userId: number, score: number | null): RatingInfo {
  const list = listByItem(db, itemId)
  authorize(db, list, userId, 'rate')
  if (score === null) db.prepare('DELETE FROM ratings WHERE item_id = ? AND user_id = ?').run(itemId, userId)
  else
    db.prepare(
      `INSERT INTO ratings (item_id, user_id, score, updated_at) VALUES (?, ?, ?, unixepoch())
       ON CONFLICT(item_id, user_id) DO UPDATE SET score = excluded.score, updated_at = excluded.updated_at`,
    ).run(itemId, userId, score)
  return ratingOf(db, list!, userId, itemId)
}
