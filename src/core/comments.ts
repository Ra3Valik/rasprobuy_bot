import type { DB } from '../db.ts'
import { AppError } from './errors.ts'
import { authorize, listByItem } from './access.ts'

export type Comment = { user_id: number; first_name: string; text: string; updated_at: number }

export function commentsOf(db: DB, itemId: number, userId: number): Comment[] {
  authorize(db, listByItem(db, itemId), userId, 'view')
  return db
    .prepare(
      `SELECT c.user_id, u.first_name, c.text, c.updated_at FROM comments c JOIN users u ON u.id = c.user_id
       WHERE c.item_id = ? ORDER BY c.updated_at`,
    )
    .all(itemId) as Comment[]
}

// писать может тот, кто может оценивать; пустой текст — удалить свой комментарий
export function setComment(db: DB, itemId: number, userId: number, text: string) {
  authorize(db, listByItem(db, itemId), userId, 'rate')
  if (!text) db.prepare('DELETE FROM comments WHERE item_id = ? AND user_id = ?').run(itemId, userId)
  else
    db.prepare(
      `INSERT INTO comments (item_id, user_id, text, updated_at) VALUES (?, ?, ?, unixepoch())
       ON CONFLICT(item_id, user_id) DO UPDATE SET text = excluded.text, updated_at = excluded.updated_at`,
    ).run(itemId, userId, text)
  return commentsOf(db, itemId, userId)
}

// свой удаляет автор комментария, чужой — владелец списка (модерация открытых списков)
export function deleteComment(db: DB, itemId: number, userId: number, authorId: number) {
  const role = authorize(db, listByItem(db, itemId), userId, 'view')
  if (authorId !== userId && role !== 'owner') throw new AppError(403, 'forbidden')
  db.prepare('DELETE FROM comments WHERE item_id = ? AND user_id = ?').run(itemId, authorId)
  return commentsOf(db, itemId, userId)
}
