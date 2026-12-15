import { createHmac, timingSafeEqual } from 'node:crypto'

export type TgUser = { id: number; first_name: string; username?: string; language_code?: string }

const MAX_AGE = 24 * 3600

// https://core.telegram.org/bots/webapps#validating-data-received-via-the-mini-app
export function checkInitData(initData: string, botToken: string, now = Math.floor(Date.now() / 1000)): TgUser | null {
  const params = new URLSearchParams(initData)
  const hash = params.get('hash')
  if (!hash) return null
  params.delete('hash')
  const check = [...params].sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, v]) => `${k}=${v}`).join('\n')
  const secret = createHmac('sha256', 'WebAppData').update(botToken).digest()
  const expected = createHmac('sha256', secret).update(check).digest()
  const got = Buffer.from(hash, 'hex')
  if (got.length !== expected.length || !timingSafeEqual(got, expected)) return null
  if (!(now - Number(params.get('auth_date')) < MAX_AGE)) return null
  try {
    const user = JSON.parse(params.get('user') ?? '')
    return typeof user?.id === 'number' && typeof user.first_name === 'string' ? user : null
  } catch {
    return null
  }
}
