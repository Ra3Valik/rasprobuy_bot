import type { DB } from '../db.ts'
import { notify, openButton } from '../bot/notify.ts'
import { AppError } from './errors.ts'
import { listByPid, roleOf } from './access.ts'

export const adminIds = () =>
  (process.env.ADMIN_IDS ?? '')
    .split(',')
    .map(s => Number(s.trim()))
    .filter(Boolean)

export const isAdmin = (userId: number) => adminIds().includes(userId)

// Жалоба на открытый список. Повторная жалоба того же человека молча игнорируется.
export function report(db: DB, pid: string, userId: number, reason?: string | null) {
  const list = listByPid(db, pid)
  if (!list || list.visibility !== 'public' || list.is_hidden) throw new AppError(404, 'not_found')
  if (roleOf(db, list, userId) === 'owner') throw new AppError(400, 'own_list')
  const r = db
    .prepare('INSERT INTO reports (list_id, reporter_id, reason, created_at) VALUES (?, ?, ?, unixepoch()) ON CONFLICT DO NOTHING')
    .run(list.id, userId, reason || null)
  if (!r.changes) return
  const { n } = db.prepare('SELECT COUNT(*) n FROM reports WHERE list_id = ?').get(list.id) as { n: number }
  const text = `⚠️ Жалоба на список «${list.title}»${reason ? `\nПричина: ${reason}` : ''}\nВсего жалоб: ${n}`
  for (const admin of adminIds())
    notify(db, admin, text, [
      [
        { text: '🙈 Скрыть', callback_data: `rh:${pid}` },
        { text: 'Игнорировать', callback_data: `ri:${pid}` },
      ],
      [openButton('Открыть список', `?list=${pid}`)],
    ])
}

// rh — скрыть список из каталога и от всех, кроме владельца; ri — закрыть жалобы без последствий
export function moderate(db: DB, adminId: number, pid: string, hide: boolean) {
  if (!isAdmin(adminId)) throw new AppError(403, 'forbidden')
  const list = listByPid(db, pid)
  if (!list) throw new AppError(404, 'not_found')
  if (hide) db.prepare('UPDATE lists SET is_hidden = 1 WHERE id = ?').run(list.id)
  db.prepare('DELETE FROM reports WHERE list_id = ?').run(list.id)
}
