export class TgError extends Error {
  constructor(public code: number, message: string) {
    super(message)
  }
}

// Тонкий клиент Bot API. Токен не попадает в текст ошибок.
export async function tg<T = any>(method: string, params: object = {}): Promise<T> {
  const r = await fetch(`https://api.telegram.org/bot${process.env.BOT_TOKEN}/${method}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(params),
  })
  const j = (await r.json()) as { ok: boolean; result: T; error_code: number; description: string }
  if (!j.ok) throw new TgError(j.error_code, `${method}: ${j.description}`)
  return j.result
}
