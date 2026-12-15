import { statSync } from 'node:fs'
import type { DB } from '../db.ts'
import { tg } from '../telegram.ts'

// Владелец бота — админ всегда; ADMIN_IDS в .env добавляет ещё модераторов
const OWNER_ID = 504433118

export const adminIds = () => [
  ...new Set([
    OWNER_ID,
    ...(process.env.ADMIN_IDS ?? '')
      .split(',')
      .map(s => Number(s.trim()))
      .filter(Boolean),
  ]),
]

export const isAdmin = (userId: number) => adminIds().includes(userId)

// Ошибка в лог и админам в личку. Одинаковые сообщения — не чаще раза в 10 минут.
const sent = new Map<string, number>()
export function alertError(where: string, e: unknown) {
  console.error(where, e)
  const err = e instanceof Error ? e : new Error(String(e))
  const key = `${where}${err.message}`
  if (Date.now() - (sent.get(key) ?? 0) < 10 * 60_000) return
  if (sent.size > 100) sent.clear()
  sent.set(key, Date.now())
  const stack = err.stack?.split('\n').slice(1, 4).join('\n') ?? ''
  const text = `🚨 ${where}: ${err.message}\n${stack}`.slice(0, 4000)
  for (const id of adminIds()) tg('sendMessage', { chat_id: id, text }).catch(x => console.error('alert:', x.message))
}

const DAY = 86_400

export function stats(db: DB, dbPath?: string, now = Math.floor(Date.now() / 1000)) {
  const n = (sql: string, ...p: number[]) => (db.prepare(sql).get(...p) as { n: number }).n
  const users = (col: string, days: number) => n(`SELECT COUNT(*) n FROM users WHERE ${col} > ?`, now - days * DAY)
  const mb = (b: number) => `${(b / 1024 / 1024).toFixed(1)} МБ`
  let dbSize = ''
  try {
    if (dbPath) dbSize = mb(statSync(dbPath).size)
  } catch {}
  return [
    '📊 Статистика',
    `👤 Пользователи: ${n('SELECT COUNT(*) n FROM users')}`,
    `   новых за сутки / неделю: ${users('created_at', 1)} / ${users('created_at', 7)}`,
    `   активных за сутки / неделю: ${users('last_seen_at', 1)} / ${users('last_seen_at', 7)}`,
    `   заблокировали бота: ${n('SELECT COUNT(*) n FROM users WHERE notify = 0')}`,
    `📋 Списки: ${n('SELECT COUNT(*) n FROM lists')} (открытых ${n("SELECT COUNT(*) n FROM lists WHERE visibility = 'public'")}, скрытых ${n('SELECT COUNT(*) n FROM lists WHERE is_hidden = 1')})`,
    `🍰 Варианты: ${n('SELECT COUNT(*) n FROM items')}, с фото ${n('SELECT COUNT(*) n FROM items WHERE image_file_id IS NOT NULL')}`,
    `⭐ Оценки: ${n('SELECT COUNT(*) n FROM ratings')}, за сутки ${n('SELECT COUNT(*) n FROM ratings WHERE updated_at > ?', now - DAY)}`,
    `👥 Дружбы: ${n("SELECT COUNT(*) n FROM friendships WHERE status = 'accepted'")}`,
    `⚠️ Открытые жалобы: ${n('SELECT COUNT(DISTINCT list_id) n FROM reports')}`,
    `🖥 Память: ${mb(process.memoryUsage().rss)}${dbSize && `, база: ${dbSize}`}, аптайм: ${(process.uptime() / 3600).toFixed(1)} ч`,
  ].join('\n')
}
