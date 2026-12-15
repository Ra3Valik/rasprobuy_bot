import { tx, type DB } from '../db.ts'
import { LIMITS } from '../limits.ts'
import { notify, openButton } from '../bot/notify.ts'
import { AppError } from './errors.ts'
import { authorize, listByPid, roleOf, type ListRow } from './access.ts'
import { areFriends } from './friends.ts'

const now = () => Math.floor(Date.now() / 1000)

export const listInviteKeyboard = (pid: string) => [
  [
    { text: '✅ Принять', callback_data: `la:${pid}` },
    { text: 'Отклонить', callback_data: `ld:${pid}` },
  ],
  [openButton('Открыть Распробуй')],
]

export function members(db: DB, list: ListRow) {
  return db
    .prepare(
      `SELECT u.id, u.first_name, u.username, m.status FROM list_members m JOIN users u ON u.id = m.user_id
       WHERE m.list_id = ? ORDER BY m.status DESC, m.created_at`,
    )
    .all(list.id) as { id: number; first_name: string; username: string | null; status: 'invited' | 'active' }[]
}

export function inviteMember(db: DB, pid: string, me: number, userId: number) {
  const list = listByPid(db, pid)
  authorize(db, list, me, 'manage')
  const l = list!
  if (l.visibility !== 'private') throw new AppError(400, 'not_private')
  if (!areFriends(db, me, userId)) throw new AppError(403, 'not_friend')
  const { n } = db.prepare('SELECT COUNT(*) n FROM list_members WHERE list_id = ?').get(l.id) as { n: number }
  if (n >= LIMITS.membersPerList) throw new AppError(409, 'limit')
  const r = db
    .prepare("INSERT INTO list_members (list_id, user_id, status, invited_by, created_at) VALUES (?, ?, 'invited', ?, ?) ON CONFLICT DO NOTHING")
    .run(l.id, userId, me, now())
  if (!r.changes) throw new AppError(409, 'already_member')
  const owner = db.prepare('SELECT first_name FROM users WHERE id = ?').get(me) as { first_name: string }
  notify(db, userId, `${owner.first_name} приглашает вас в закрытый список «${l.title}»`, listInviteKeyboard(pid))
}

function ownInvite(db: DB, pid: string, me: number) {
  const list = listByPid(db, pid)
  if (!list || roleOf(db, list, me) !== 'invited') throw new AppError(404, 'no_invite')
  return list
}

export function acceptList(db: DB, pid: string, me: number) {
  const l = ownInvite(db, pid, me)
  db.prepare("UPDATE list_members SET status = 'active' WHERE list_id = ? AND user_id = ?").run(l.id, me)
  return l
}

export function declineList(db: DB, pid: string, me: number) {
  const l = ownInvite(db, pid, me)
  db.prepare('DELETE FROM list_members WHERE list_id = ? AND user_id = ?').run(l.id, me)
}

// Владелец исключает участника (или отзывает приглашение), участник выходит сам.
// Оценки ушедшего в этом списке удаляются.
export function removeMember(db: DB, pid: string, me: number, userId: number) {
  const list = listByPid(db, pid)
  authorize(db, list, me, me === userId ? 'leave' : 'manage')
  const l = list!
  tx(db, () => {
    const r = db.prepare('DELETE FROM list_members WHERE list_id = ? AND user_id = ?').run(l.id, userId)
    if (!r.changes) throw new AppError(404, 'not_member')
    db.prepare('DELETE FROM ratings WHERE user_id = ? AND item_id IN (SELECT id FROM items WHERE list_id = ?)').run(userId, l.id)
  })
}
