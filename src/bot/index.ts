import type { DB } from '../db.ts'
import { upsertUser } from '../core/users.ts'
import { AppError } from '../core/errors.ts'
import { acceptFriend, removeFriend, requestByInvite } from '../core/friends.ts'
import { acceptList, declineList } from '../core/members.ts'
import { moderate } from '../core/reports.ts'
import { alertError, isAdmin, stats } from '../core/admin.ts'
import { tg } from '../telegram.ts'
import { friendRequestKeyboard, openButton } from './notify.ts'

export type BotCfg = { db: DB; dbPath?: string }

const HELP = 'Распробуй хранит списки того, что вы пробовали, с оценками от 1 до 10. Делитесь ими с друзьями или со всеми.'

const ERRORS: Record<string, string> = {
  invite_expired: 'Ссылка-приглашение устарела. Попросите прислать новую.',
  own_invite: 'Это ваша собственная ссылка — отправьте её другу.',
  already_friends: 'Вы уже друзья.',
  no_request: 'Запрос уже неактуален.',
  no_invite: 'Приглашение уже неактуально.',
  limit: 'Достигнут лимит друзей.',
}
const errorText = (e: unknown) => {
  if (e instanceof AppError) return ERRORS[e.code] ?? 'Не получилось.'
  alertError('bot', e)
  return 'Что-то пошло не так.'
}

export async function handleUpdate(update: any, cfg: BotCfg) {
  if (update.callback_query) return handleCallback(update.callback_query, cfg)
  const msg = update.message
  if (!msg?.text || !msg.from || msg.chat.type !== 'private') return
  const { db } = cfg
  upsertUser(db, msg.from)
  db.prepare('UPDATE users SET notify = 1 WHERE id = ?').run(msg.from.id) // написал боту, значит не заблокировал
  const send = (text: string, keyboard?: object[][]) =>
    tg('sendMessage', { chat_id: msg.chat.id, text, reply_markup: keyboard && { inline_keyboard: keyboard } })
  const [cmd, arg = ''] = msg.text.split(/\s+/)

  if (cmd === '/start' && arg.startsWith('f_')) {
    try {
      const r = requestByInvite(db, msg.from.id, arg.slice(2))
      if (r.status === 'accepted') return send(`Вы с ${r.ownerName} теперь друзья 🎉`, [[openButton('Открыть друзей', '?tab=friends')]])
      return send(`${r.ownerName} хочет добавить вас в друзья в Распробуй. Друзья могут приглашать друг друга в закрытые списки.`, friendRequestKeyboard(r.ownerId))
    } catch (e) {
      return send(errorText(e), [[openButton('Открыть Распробуй')]])
    }
  }
  if (cmd.startsWith('/stats') && isAdmin(msg.from.id)) return send(stats(db, cfg.dbPath))
  if (cmd.startsWith('/friends')) return send('Ваши друзья и запросы:', [[openButton('Открыть друзей', '?tab=friends')]])
  const text = cmd.startsWith('/help') ? HELP : `Привет! ${HELP}`
  return send(text, [[openButton('Открыть Распробуй')]])
}

async function handleCallback(cb: any, { db }: BotCfg) {
  upsertUser(db, cb.from)
  const me: number = cb.from.id
  const [action, arg = ''] = String(cb.data ?? '').split(':')
  let result: string
  let keyboard: object[][] | undefined
  try {
    if (action === 'fa') {
      acceptFriend(db, me, Number(arg))
      result = '✅ Теперь вы друзья'
    } else if (action === 'fd') {
      removeFriend(db, me, Number(arg))
      result = 'Запрос отклонён'
    } else if (action === 'la') {
      acceptList(db, arg, me)
      result = '✅ Приглашение принято'
      keyboard = [[openButton('Открыть список', `?list=${arg}`)]]
    } else if (action === 'ld') {
      declineList(db, arg, me)
      result = 'Приглашение отклонено'
    } else if (action === 'rh' || action === 'ri') {
      moderate(db, me, arg, action === 'rh')
      result = action === 'rh' ? '🙈 Список скрыт' : 'Жалобы закрыты'
    } else result = 'Неизвестная команда'
  } catch (e) {
    result = errorText(e)
  }
  await tg('answerCallbackQuery', { callback_query_id: cb.id, text: result })
  // убираем кнопки и дописываем итог к исходному сообщению
  if (cb.message)
    await tg('editMessageText', {
      chat_id: cb.message.chat.id,
      message_id: cb.message.message_id,
      text: `${cb.message.text}\n\n${result}`,
      reply_markup: keyboard && { inline_keyboard: keyboard },
    })
}
