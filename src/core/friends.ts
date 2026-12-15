import { randomBytes } from 'node:crypto'
import type { DB } from '../db.ts'
import { LIMITS } from '../limits.ts'
import { notify, openButton } from '../bot/notify.ts'
import { AppError } from './errors.ts'

const now = () => Math.floor(Date.now() / 1000)
const pair = (a: number, b: number) => (a < b ? [a, b] : [b, a])
const INVITE_TTL = 7 * 86400

type Friendship = { status: 'pending' | 'accepted'; requested_by: number }
const getFriendship = (db: DB, a: number, b: number) =>
  db.prepare('SELECT status, requested_by FROM friendships WHERE user_low = ? AND user_high = ?').get(...pair(a, b)) as
    | Friendship
    | undefined

export const areFriends = (db: DB, a: number, b: number) => getFriendship(db, a, b)?.status === 'accepted'

const friendsCount = (db: DB, id: number) =>
  (
    db
      .prepare("SELECT COUNT(*) n FROM friendships WHERE (user_low = ? OR user_high = ?) AND status = 'accepted'")
      .get(id, id) as { n: number }
  ).n

const name = (db: DB, id: number) => (db.prepare('SELECT first_name FROM users WHERE id = ?').get(id) as { first_name: string }).first_name

export function createInvite(db: DB, userId: number) {
  const t = now()
  db.prepare('DELETE FROM friend_invites WHERE expires_at <= ?').run(t)
  const token = randomBytes(12).toString('base64url') // 16 символов
  db.prepare('INSERT INTO friend_invites (token, owner_id, expires_at) VALUES (?, ?, ?)').run(token, userId, t + INVITE_TTL)
  return token
}

// Пользователь открыл ссылку владельца токена: создаётся запрос, который он сам подтверждает в боте.
// Встречный запрос (владелец уже открывал ссылку этого пользователя) сразу делает их друзьями.
export function requestByInvite(db: DB, userId: number, token: string): { ownerId: number; ownerName: string; status: 'pending' | 'accepted' } {
  const inv = db.prepare('SELECT owner_id FROM friend_invites WHERE token = ? AND expires_at > ?').get(token, now()) as
    | { owner_id: number }
    | undefined
  if (!inv) throw new AppError(404, 'invite_expired')
  const ownerId = inv.owner_id
  if (ownerId === userId) throw new AppError(400, 'own_invite')
  const f = getFriendship(db, ownerId, userId)
  if (f?.status === 'accepted') throw new AppError(409, 'already_friends')
  if (f?.requested_by === userId) {
    acceptFriend(db, ownerId, userId)
    return { ownerId, ownerName: name(db, ownerId), status: 'accepted' }
  }
  if (!f)
    db.prepare("INSERT INTO friendships (user_low, user_high, status, requested_by, created_at) VALUES (?, ?, 'pending', ?, ?)").run(
      ...pair(ownerId, userId),
      ownerId,
      now(),
    )
  return { ownerId, ownerName: name(db, ownerId), status: 'pending' }
}

// me принимает запрос, отправленный от имени fromId
export function acceptFriend(db: DB, me: number, fromId: number) {
  const f = getFriendship(db, me, fromId)
  if (f?.status === 'accepted') return
  if (!f || f.requested_by !== fromId) throw new AppError(404, 'no_request')
  if (friendsCount(db, me) >= LIMITS.friends || friendsCount(db, fromId) >= LIMITS.friends) throw new AppError(409, 'limit')
  db.prepare("UPDATE friendships SET status = 'accepted' WHERE user_low = ? AND user_high = ?").run(...pair(me, fromId))
  notify(db, fromId, `${name(db, me)} теперь у вас в друзьях 🎉`, [[openButton('Открыть друзей', '?tab=friends')]])
}

// Удалить из друзей, отклонить входящий или отменить исходящий запрос.
// Из выданных закрытых списков человек не удаляется: это делает владелец.
export function removeFriend(db: DB, me: number, otherId: number) {
  db.prepare('DELETE FROM friendships WHERE user_low = ? AND user_high = ?').run(...pair(me, otherId))
}

export function listFriends(db: DB, me: number) {
  const rows = db
    .prepare(
      `SELECT u.id, u.first_name, u.username, f.status, f.requested_by FROM friendships f
       JOIN users u ON u.id = CASE WHEN f.user_low = ? THEN f.user_high ELSE f.user_low END
       WHERE f.user_low = ? OR f.user_high = ? ORDER BY u.first_name`,
    )
    .all(me, me, me) as { id: number; first_name: string; username: string | null; status: string; requested_by: number }[]
  const strip = ({ status, requested_by, ...u }: (typeof rows)[number]) => u
  return {
    friends: rows.filter(r => r.status === 'accepted').map(strip),
    incoming: rows.filter(r => r.status === 'pending' && r.requested_by !== me).map(strip),
    outgoing: rows.filter(r => r.status === 'pending' && r.requested_by === me).map(strip),
  }
}
