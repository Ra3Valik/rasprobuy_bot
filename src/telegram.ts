// без parameter properties: файл запускается и через node --experimental-strip-types
export class TgError extends Error {
  code: number
  constructor(code: number, message: string) {
    super(message)
    this.code = code
  }
}

// Тонкий клиент Bot API. Токен не попадает в текст ошибок.
// FormData уходит как multipart (загрузка файлов), остальное — JSON.
export async function tg<T = any>(method: string, params: object | FormData = {}): Promise<T> {
  const multipart = params instanceof FormData
  const r = await fetch(`https://api.telegram.org/bot${process.env.BOT_TOKEN}/${method}`, {
    method: 'POST',
    headers: multipart ? {} : { 'content-type': 'application/json' },
    body: multipart ? params : JSON.stringify(params),
  })
  const j = (await r.json()) as { ok: boolean; result: T; error_code: number; description: string }
  if (!j.ok) throw new TgError(j.error_code, `${method}: ${j.description}`)
  return j.result
}
