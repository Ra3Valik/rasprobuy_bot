import { describe, expect, it } from 'vitest'
import { checkInitData } from '../src/auth.ts'
import { setup, sign, TOKEN } from './helpers.ts'

const alice = { id: 1, first_name: 'Alice', username: 'alice', language_code: 'en' }

describe('initData', () => {
  it('accepts a valid signature', () => {
    expect(checkInitData(sign(alice), TOKEN)?.id).toBe(1)
  })
  it('rejects a wrong token, tampering and stale auth_date', () => {
    expect(checkInitData(sign(alice, undefined, '999:other'), TOKEN)).toBeNull()
    expect(checkInitData(sign(alice).replace('Alice', 'Mallory'), TOKEN)).toBeNull()
    expect(checkInitData(sign(alice, Math.floor(Date.now() / 1000) - 25 * 3600), TOKEN)).toBeNull()
    expect(checkInitData('', TOKEN)).toBeNull()
  })
})

describe('http', () => {
  it('applies migrations', () => {
    const { db } = setup()
    expect((db.prepare('PRAGMA user_version').get() as any).user_version).toBe(3)
    expect((db.prepare('PRAGMA foreign_keys').get() as any).foreign_keys).toBe(1)
  })

  it('/health', async () => {
    const { db, req } = setup()
    expect(await (await req('/health')).text()).toMatch(/^ok \d+ dev$/)
    db.close()
    expect((await req('/health')).status).toBe(500)
  })

  it('/api/me needs initData and upserts the user', async () => {
    const { db, req } = setup()
    expect((await req('/api/me')).status).toBe(401)
    const r = await req('/api/me', { headers: { authorization: `tma ${sign(alice)}` } })
    expect(r.status).toBe(200)
    expect(r.headers.get('cache-control')).toBe('no-store')
    expect(await r.json()).toMatchObject({ id: 1, first_name: 'Alice', lang: 'en' })
    db.prepare('UPDATE users SET is_banned = 1 WHERE id = 1').run()
    expect((await req('/api/me', { headers: { authorization: `tma ${sign(alice)}` } })).status).toBe(403)
  })

  it('webhook checks the secret header', async () => {
    const { req } = setup()
    const body = JSON.stringify({ update_id: 1 })
    expect((await req('/bot/webhook', { method: 'POST', body })).status).toBe(403)
    const ok = await req('/bot/webhook', { method: 'POST', body, headers: { 'x-telegram-bot-api-secret-token': 's3cret' } })
    expect(ok.status).toBe(200)
  })
})
