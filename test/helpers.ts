import { createHmac } from 'node:crypto'
import { openDb } from '../src/db.ts'
import { createApp, type Cfg } from '../src/app.ts'

export const TOKEN = '123:test'

export function sign(user: object, authDate = Math.floor(Date.now() / 1000), token = TOKEN) {
  const p = new URLSearchParams({ auth_date: String(authDate), query_id: 'q', user: JSON.stringify(user) })
  const check = [...p].sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, v]) => `${k}=${v}`).join('\n')
  const secret = createHmac('sha256', 'WebAppData').update(token).digest()
  p.set('hash', createHmac('sha256', secret).update(check).digest('hex'))
  return p.toString()
}

export const tgCalls: { method: string; body: any }[] = []

export const authHeader =(id: number) => ({ authorization: `tma ${sign({ id, first_name: `U${id}` })}` })

export function setup(cfg: Partial<Cfg> = {}) {
  const db = openDb(':memory:')
  const app = createApp({ db, botToken: TOKEN, webhookSecret: 's3cret', botUsername: 'test_bot', appName: 'app', rateLimit: Infinity, ...cfg })
  const req = (path: string, init: RequestInit = {}) => app.request(path, init)
  // клиент от имени пользователя id
  const as = (id: number) => {
    const auth = authHeader(id)
    const call = async (method: string, path: string, body?: object) => {
      const r = await req(`/api${path}`, { method, headers: { ...auth, 'content-type': 'application/json' }, body: body && JSON.stringify(body) })
      return { status: r.status, body: (await r.json()) as any }
    }
    return {
      get: (p: string) => call('GET', p),
      post: (p: string, b: object = {}) => call('POST', p, b),
      patch: (p: string, b: object) => call('PATCH', p, b),
      put: (p: string, b: object) => call('PUT', p, b),
      del: (p: string) => call('DELETE', p),
    }
  }
  const webhook = (update: object) =>
    req('/bot/webhook', { method: 'POST', body: JSON.stringify(update), headers: { 'x-telegram-bot-api-secret-token': 's3cret' } })
  const start = (id: number, text: string) =>
    webhook({ message: { text, from: { id, first_name: `U${id}` }, chat: { id, type: 'private' } } })
  const press = (id: number, data: string) =>
    webhook({ callback_query: { id: 'cb', data, from: { id, first_name: `U${id}` }, message: { chat: { id }, message_id: 1, text: 'msg' } } })
  return { app, db, req, as, webhook, start, press }
}
