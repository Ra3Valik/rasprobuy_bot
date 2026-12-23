import { mkdtempSync, readdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { request } from 'node:http'
import type { AddressInfo } from 'node:net'
import { serve } from '@hono/node-server'
import { describe, expect, it, vi } from 'vitest'
import { authHeader, setup, tgCalls } from './helpers.ts'
import { openDb } from '../src/db.ts'
import { backup } from '../src/backup.ts'
import { alertError } from '../src/core/admin.ts'

const A = 1, B = 2, OWNER = 504433118
const flush = () => new Promise(r => setTimeout(r))
const sent = (chatId: number) => tgCalls.filter(c => c.method === 'sendMessage' && c.body.chat_id === chatId)

describe('polish', () => {
  it('rate limit per user', async () => {
    const t = setup({ rateLimit: 2 })
    expect((await t.as(A).get('/me')).status).toBe(200)
    expect((await t.as(A).get('/me')).status).toBe(200)
    expect((await t.as(A).get('/me')).body.error.code).toBe('rate_limited')
    expect((await t.as(B).get('/me')).status).toBe(200)
  })

  it('language switch', async () => {
    const t = setup()
    expect((await t.as(A).get('/me')).body.lang).toBe('ru')
    expect((await t.as(A).patch('/me', { lang: 'de' })).status).toBe(400)
    await t.as(A).patch('/me', { lang: 'en' })
    expect((await t.as(A).get('/me')).body.lang).toBe('en') // повторный вход язык не сбрасывает
  })

  it('delete my data: own lists, my items in other lists, ratings; others intact', async () => {
    const t = setup()
    const a = t.as(A), b = t.as(B)
    const { public_id: mine } = (await a.post('/lists', { title: 'Мой', visibility: 'public' })).body
    const myCat = (await a.post(`/lists/${mine}/categories`, { title: 'К' })).body.id
    const myItem = (await a.post(`/categories/${myCat}/items`, { title: 'Мой вариант' })).body.id
    const { public_id: theirs } = (await b.post('/lists', { title: 'Чужой' })).body
    const cat = (await b.post(`/lists/${theirs}/categories`, { title: 'К' })).body.id
    const bItem = (await b.post(`/categories/${cat}/items`, { title: 'Вариант B' })).body.id
    // A — участник закрытого списка B и добавил туда вариант с фото
    t.db.prepare("INSERT INTO friendships VALUES (1, 2, 'accepted', 1, 0)").run()
    await b.post(`/lists/${theirs}/members`, { userId: A })
    await a.post(`/lists/${theirs}/accept`)
    const aItem = (await a.post(`/categories/${cat}/items`, { title: 'Вариант A' })).body.id
    t.db.prepare('UPDATE items SET image_message_id = 77, image_file_id = ?, image_unique_id = ? WHERE id = ?').run('f', 'u', aItem)
    t.db.prepare('UPDATE items SET image_message_id = 78, image_file_id = ?, image_unique_id = ? WHERE id = ?').run('f', 'u', myItem)
    await a.put(`/items/${bItem}/rating`, { score: 9 })
    await b.put(`/items/${myItem}/rating`, { score: 5 })

    expect((await a.del('/me')).status).toBe(200)
    await flush()
    expect(tgCalls.filter(c => c.method === 'deleteMessage').map(c => c.body.message_id).sort()).toEqual([77, 78])
    expect((await b.get(`/lists/${mine}`)).status).toBe(404)
    const list = (await b.get(`/lists/${theirs}`)).body
    expect(list.items.map((i: any) => i.title)).toEqual(['Вариант B'])
    expect(list.items[0].scores).not.toHaveProperty(String(A))
    expect(t.db.prepare('SELECT COUNT(*) n FROM ratings').get()).toEqual({ n: 0 })
  })

  it('/stats only for admins', async () => {
    const t = setup()
    await t.start(OWNER, '/stats')
    expect(sent(OWNER)[0].body.text).toContain('Статистика')
    expect(sent(OWNER)[0].body.text).toContain('Сборка: dev')
    await t.start(A, '/stats')
    expect(sent(A)[0].body.text).toContain('Привет')
  })

  it('errors are sent to admins, same error throttled', async () => {
    alertError('test', new Error('boom'))
    alertError('test', new Error('boom'))
    await flush()
    expect(sent(OWNER).map(c => c.body.text.split('\n')[0])).toEqual(['🚨 test: boom'])
  })

  it('client disconnect during upload is logged, not sent to admins', async () => {
    const log = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const t = setup()
    const server = serve({ fetch: t.app.fetch, hostname: '127.0.0.1', port: 0 })
    try {
      await new Promise<void>(r => server.once('listening', () => r()))
      const headers = { ...authHeader(A), 'content-type': 'multipart/form-data; boundary=x', 'content-length': 1000 }
      const { port } = server.address() as AddressInfo
      const req = request({ host: '127.0.0.1', port, path: '/api/items/6/image', method: 'POST', headers })
      req.on('error', () => {})
      req.write('--x\r\n')
      await new Promise(r => setTimeout(r, 100))
      req.destroy() // приложение закрыли посреди загрузки
      await vi.waitFor(() => expect(log).toHaveBeenCalledWith('client aborted: POST /api/items/6/image'))
      expect(sent(OWNER)).toEqual([])
    } finally {
      server.close()
      log.mockRestore()
    }
  })

  it('daily backup keeps 7 copies', () => {
    const dir = mkdtempSync(join(tmpdir(), 'rb-'))
    const path = join(dir, 'rasprobuy.db')
    const db = openDb(path)
    for (let d = 1; d <= 8; d++) writeFileSync(join(dir, `rasprobuy-2026-01-0${d}.db`), '')
    expect(backup(db, path, new Date('2026-02-01T10:00:00Z'))).toBe(true)
    expect(backup(db, path, new Date('2026-02-01T20:00:00Z'))).toBe(false)
    const copies = readdirSync(dir).filter(f => f.startsWith('rasprobuy-')).sort()
    expect(copies).toHaveLength(7)
    expect(copies.at(-1)).toBe('rasprobuy-2026-02-01.db')
    expect(openDb(join(dir, copies.at(-1)!)).prepare('SELECT COUNT(*) n FROM users').get()).toEqual({ n: 0 })
    db.close()
  })
})
