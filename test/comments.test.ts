import { describe, expect, it } from 'vitest'
import { setup } from './helpers.ts'

const A = 1, B = 2, C = 3

describe('comments', () => {
  it('thread: many per user, author or owner deletes, private list closed to strangers', async () => {
    const t = setup()
    const a = t.as(A), b = t.as(B), c = t.as(C)
    const { public_id } = (await a.post('/lists', { title: 'Открытый', visibility: 'public' })).body
    const cat = (await a.post(`/lists/${public_id}/categories`, { title: 'К' })).body.id
    const item = (await a.post(`/categories/${cat}/items`, { title: 'В' })).body.id

    await b.post(`/items/${item}/comments`, { text: 'слишком сладко' })
    await c.post(`/items/${item}/comments`, { text: 'топ' })
    const r = await b.post(`/items/${item}/comments`, { text: '  хотя норм  ' })
    expect(r.status).toBe(201)
    expect(r.body.map((x: any) => [x.first_name, x.text])).toEqual([['U2', 'слишком сладко'], ['U3', 'топ'], ['U2', 'хотя норм']])
    expect((await c.get(`/lists/${public_id}`)).body.items[0].comments).toBe(3)
    const [b1, c1, b2] = r.body.map((x: any) => x.id)

    expect((await c.del(`/comments/${b1}`)).status).toBe(403) // чужой — только владелец списка
    expect((await b.del(`/comments/${b1}`)).body.map((x: any) => x.id)).toEqual([c1, b2])
    expect((await a.del(`/comments/${c1}`)).body.map((x: any) => x.id)).toEqual([b2])
    expect((await c.post(`/items/${item}/comments`, { text: '   ' })).status).toBe(400)
    expect((await c.post(`/items/${item}/comments`, { text: 'x'.repeat(501) })).status).toBe(400)

    const { public_id: priv } = (await a.post('/lists', { title: 'Закрытый' })).body
    const pcat = (await a.post(`/lists/${priv}/categories`, { title: 'К' })).body.id
    const pitem = (await a.post(`/categories/${pcat}/items`, { title: 'В' })).body.id
    expect((await b.get(`/items/${pitem}/comments`)).status).toBe(403)
    expect((await b.post(`/items/${pitem}/comments`, { text: 'hi' })).status).toBe(403)
  })

  it('migration 0003 keeps existing comments', async () => {
    const { DatabaseSync } = await import('node:sqlite')
    const db = new DatabaseSync(':memory:')
    db.exec(`CREATE TABLE users (id INTEGER PRIMARY KEY); CREATE TABLE items (id INTEGER PRIMARY KEY);
      CREATE TABLE comments (item_id INTEGER, user_id INTEGER, text TEXT NOT NULL, updated_at INTEGER NOT NULL, PRIMARY KEY (item_id, user_id));
      INSERT INTO users VALUES (1); INSERT INTO items VALUES (5); INSERT INTO comments VALUES (5, 1, 'старый', 100);`)
    const { readFileSync } = await import('node:fs')
    db.exec(readFileSync(new URL('../migrations/0003_comments_thread.sql', import.meta.url), 'utf8'))
    expect(db.prepare('SELECT id, item_id, user_id, text, created_at FROM comments').all()).toEqual([
      { id: 1, item_id: 5, user_id: 1, text: 'старый', created_at: 100 },
    ])
  })
})
