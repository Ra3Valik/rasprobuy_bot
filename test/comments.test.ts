import { describe, expect, it } from 'vitest'
import { setup } from './helpers.ts'

const A = 1, B = 2, C = 3

describe('comments', () => {
  it('one per user, edit, delete; owner moderates; private list closed to strangers', async () => {
    const t = setup()
    const a = t.as(A), b = t.as(B), c = t.as(C)
    const { public_id } = (await a.post('/lists', { title: 'Открытый', visibility: 'public' })).body
    const cat = (await a.post(`/lists/${public_id}/categories`, { title: 'К' })).body.id
    const item = (await a.post(`/categories/${cat}/items`, { title: 'В' })).body.id

    await b.put(`/items/${item}/comment`, { text: 'слишком сладко' })
    const r = await b.put(`/items/${item}/comment`, { text: '  передумал, норм  ' })
    expect(r.body.map((x: any) => [x.first_name, x.text])).toEqual([['U2', 'передумал, норм']])
    await c.put(`/items/${item}/comment`, { text: 'топ' })
    expect((await c.get(`/items/${item}/comments`)).body).toHaveLength(2)

    expect((await c.del(`/items/${item}/comments/${B}`)).status).toBe(403) // чужой — только владелец
    expect((await a.del(`/items/${item}/comments/${B}`)).body.map((x: any) => x.user_id)).toEqual([C])
    expect((await c.put(`/items/${item}/comment`, { text: '' })).body).toEqual([]) // пустой текст — удалить свой
    expect((await c.put(`/items/${item}/comment`, { text: 'x'.repeat(501) })).status).toBe(400)

    const { public_id: priv } = (await a.post('/lists', { title: 'Закрытый' })).body
    const pcat = (await a.post(`/lists/${priv}/categories`, { title: 'К' })).body.id
    const pitem = (await a.post(`/categories/${pcat}/items`, { title: 'В' })).body.id
    expect((await b.get(`/items/${pitem}/comments`)).status).toBe(403)
    expect((await b.put(`/items/${pitem}/comment`, { text: 'hi' })).status).toBe(403)
  })
})
