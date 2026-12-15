import type { DB } from '../db.ts'
import { upsertUser } from '../core/users.ts'
import { tg } from '../telegram.ts'

export type BotCfg = { db: DB; publicUrl: string }

const HELP = 'Распробуй хранит списки того, что вы пробовали, с оценками от 1 до 10. Делитесь ими с друзьями или со всеми.'

export async function handleUpdate(update: any, cfg: BotCfg) {
  const msg = update.message
  if (!msg?.text || !msg.from || msg.chat.type !== 'private') return
  upsertUser(cfg.db, msg.from)
  cfg.db.prepare('UPDATE users SET notify = 1 WHERE id = ?').run(msg.from.id) // написал боту, значит не заблокировал
  const cmd = msg.text.split(/[\s@]/)[0]
  const button = { inline_keyboard: [[{ text: 'Открыть Распробуй', web_app: { url: cfg.publicUrl } }]] }
  // ponytail: /friends пока открывает главный экран, переход на вкладку появится на этапе 4
  const text = cmd === '/help' ? HELP : `Привет! ${HELP}`
  await tg('sendMessage', { chat_id: msg.chat.id, text, reply_markup: button })
}
