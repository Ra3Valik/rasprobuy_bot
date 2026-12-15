import type { DB } from '../db.ts'
import { tg, TgError } from '../telegram.ts'

export type Button = { text: string; callback_data: string } | { text: string; web_app: { url: string } }

export const openButton = (text: string, query = '') => ({ text, web_app: { url: `${process.env.PUBLIC_URL}${query}` } })

// Уведомление в личку. Не блокирует операцию: ошибки логируются,
// 403 (бот заблокирован) выключает уведомления пользователю.
export function notify(db: DB, userId: number, text: string, keyboard?: Button[][]) {
  const u = db.prepare('SELECT notify FROM users WHERE id = ?').get(userId) as { notify: number } | undefined
  if (!u?.notify) return
  tg('sendMessage', { chat_id: userId, text, reply_markup: keyboard && { inline_keyboard: keyboard } }).catch(e => {
    if (e instanceof TgError && e.code === 403) db.prepare('UPDATE users SET notify = 0 WHERE id = ?').run(userId)
    else console.error('notify:', e.message)
  })
}

export const friendRequestKeyboard = (fromId: number): Button[][] => [
  [
    { text: '✅ Принять', callback_data: `fa:${fromId}` },
    { text: 'Отклонить', callback_data: `fd:${fromId}` },
  ],
]
