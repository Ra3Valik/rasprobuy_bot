import type { DB } from '../db.ts'
import { AppError } from './errors.ts'
import { authorize, listByItem } from './access.ts'

export type Comment = { id: number; user_id: number; first_name: string; text: string; created_at: number }

export function commentsOf(db: DB, itemId: number, userId: number): Comment[] {
  authorize(db, listByItem(db, itemId), userId, 'view')
  return db
    .prepare(
      `SELECT c.id, c.user_id, u.first_name, c.text, c.created_at FROM comments c JOIN users u ON u.id = c.user_id
       WHERE c.item_id = ? ORDER BY c.id`,
    )
    .all(itemId) as Comment[]
}

// ponytail: от флуда защищает только общий лимит запросов в минуту; лимит на вариант — если начнут спамить
// писать может тот, кто может оценивать
export function addComment(db: DB, itemId: number, userId: number, text: string) {
  authorize(db, listByItem(db, itemId), userId, 'rate')
  db.prepare('INSERT INTO comments (item_id, user_id, text, created_at) VALUES (?, ?, ?, unixepoch())').run(itemId, userId, text)
  return commentsOf(db, itemId, userId)
}

// свой удаляет автор комментария, чужой — владелец списка (модерация открытых списков)
export function deleteComment(db: DB, id: number, userId: number) {
  const c = db.prepare('SELECT item_id, user_id FROM comments WHERE id = ?').get(id) as { item_id: number; user_id: number } | undefined
  if (!c) throw new AppError(404, 'not_found')
  const role = authorize(db, listByItem(db, c.item_id), userId, 'view')
  if (c.user_id !== userId && role !== 'owner') throw new AppError(403, 'forbidden')
  db.prepare('DELETE FROM comments WHERE id = ?').run(id)
  return commentsOf(db, c.item_id, userId)
}
