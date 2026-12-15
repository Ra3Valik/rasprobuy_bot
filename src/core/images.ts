import { createHmac, timingSafeEqual } from 'node:crypto'
import type { DB } from '../db.ts'
import { LIMITS } from '../limits.ts'
import { tg } from '../telegram.ts'
import { AppError } from './errors.ts'
import { itemAccess } from './lists.ts'

// Картинки живут в приватном канале-хранилище (STORAGE_CHAT_ID), в базе только file_id и message_id.

const TYPES = ['image/jpeg', 'image/png', 'image/webp']

// photo — загруженный файл или ссылка: по ссылке Telegram скачивает картинку сам, мимо нашего сервера
export async function setImage(db: DB, itemId: number, userId: number, photo: File | string) {
  const { item } = itemAccess(db, itemId, userId)
  const form = new FormData()
  form.set('chat_id', process.env.STORAGE_CHAT_ID!)
  if (typeof photo === 'string') form.set('photo', photo)
  else {
    if (!TYPES.includes(photo.type)) throw new AppError(400, 'bad_image_type')
    if (photo.size > LIMITS.imageBytes) throw new AppError(400, 'image_too_large')
    form.set('photo', photo, photo.name || 'photo.jpg')
  }
  form.set('disable_notification', 'true')
  const msg = await tg<{ message_id: number; photo: { file_id: string; file_unique_id: string }[] }>('sendPhoto', form)
  const big = msg.photo[msg.photo.length - 1] // размеры идут по возрастанию
  db.prepare('UPDATE items SET image_file_id = ?, image_unique_id = ?, image_message_id = ?, updated_at = unixepoch() WHERE id = ?').run(
    big.file_id,
    big.file_unique_id,
    msg.message_id,
    itemId,
  )
  dropImages([item.image_message_id])
  return { image: imageUrl(itemId, big.file_unique_id) }
}

export function removeImage(db: DB, itemId: number, userId: number) {
  const { item } = itemAccess(db, itemId, userId)
  db.prepare('UPDATE items SET image_file_id = NULL, image_unique_id = NULL, image_message_id = NULL WHERE id = ?').run(itemId)
  dropImages([item.image_message_id])
}

// Удаление сообщений из хранилища; ошибка не блокирует основную операцию
export function dropImages(messageIds: (number | null)[]) {
  for (const id of messageIds) {
    if (id)
      tg('deleteMessage', { chat_id: process.env.STORAGE_CHAT_ID, message_id: id }).catch(e =>
        console.error('deleteMessage:', e.message),
      )
  }
}

// ---------- подписанные ссылки ----------

const sign = (itemId: number, uniqueId: string, exp: number) =>
  createHmac('sha256', process.env.IMG_SECRET!).update(`${itemId}${uniqueId}${exp}`).digest('base64url')

// Ссылка живёт до конца текущих суток (UTC): внутри дня URL не меняется и картинка кэшируется
export function imageUrl(itemId: number, uniqueId: string | null, now = Date.now()) {
  if (!uniqueId) return null
  const exp = Math.ceil((now + 1) / 86_400_000) * 86_400
  return `img/${itemId}?exp=${exp}&sig=${sign(itemId, uniqueId, exp)}`
}

export function checkImageUrl(itemId: number, uniqueId: string, exp: number, sig: string, now = Date.now()) {
  if (!(exp * 1000 > now)) return false
  const a = Buffer.from(sign(itemId, uniqueId, exp))
  const b = Buffer.from(sig)
  return a.length === b.length && timingSafeEqual(a, b)
}

// ---------- прокси ----------

// file_path у Telegram живёт не меньше часа; держим 50 минут, не больше 1000 записей
const paths = new Map<string, { path: string; until: number }>()
const PATH_TTL = 50 * 60_000

async function filePath(fileId: string) {
  const hit = paths.get(fileId)
  if (hit && hit.until > Date.now()) return hit.path
  const { file_path } = await tg<{ file_path: string }>('getFile', { file_id: fileId })
  paths.delete(fileId)
  if (paths.size >= 1000) paths.delete(paths.keys().next().value!) // самая старая запись
  paths.set(fileId, { path: file_path, until: Date.now() + PATH_TTL })
  return file_path
}

export async function proxyImage(db: DB, itemId: number, exp: number, sig: string): Promise<Response> {
  const row = db.prepare('SELECT image_file_id, image_unique_id FROM items WHERE id = ?').get(itemId) as
    | { image_file_id: string | null; image_unique_id: string | null }
    | undefined
  if (!row?.image_file_id || !checkImageUrl(itemId, row.image_unique_id!, exp, sig)) return new Response(null, { status: 404 })
  const r = await fetch(`https://api.telegram.org/file/bot${process.env.BOT_TOKEN}/${await filePath(row.image_file_id)}`)
  if (!r.ok) {
    paths.delete(row.image_file_id)
    return new Response(null, { status: 502 })
  }
  // байты не кэшируем на сервере: отдаём потоком, повторы кэширует WebView
  return new Response(r.body, { headers: { 'content-type': 'image/jpeg', 'cache-control': 'private, max-age=86400' } })
}
