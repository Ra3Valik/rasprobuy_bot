import { describe, expect, it } from 'vitest'
import { can } from '../src/core/access.ts'
import { setup } from './helpers.ts'

const OWNER = 1, MEMBER = 2, STRANGER = 3, INVITED = 4

async function world(visibility: 'public' | 'private') {
  const t = setup()
  const owner = t.as(OWNER)
  for (const id of [MEMBER, STRANGER, INVITED]) await t.as(id).get('/me') // создать пользователей
  const { public_id: pid } = (await owner.post('/lists', { title: 'Торты', visibility })).body
  const cat = (await owner.post(`/lists/${pid}/categories`, { title: 'Наполеон' })).body
  const item = (await owner.post(`/categories/${cat.id}/items`, { title: 'Из «Буше»' })).body
  const listId = (t.db.prepare('SELECT id FROM lists WHERE public_id = ?').get(pid) as any).id
  t.db.prepare("INSERT INTO list_members VALUES (?, ?, 'active', 1, 0), (?, ?, 'invited', 1, 0)").run(listId, MEMBER, listId, INVITED)
  return { ...t, pid, cat, item }
}

// Матрица доступа из ТЗ: действие → кто может (по видимости списка)
const MATRIX = {
  private: {
    view: [OWNER, MEMBER],
    rate: [OWNER, MEMBER],
    add: [OWNER, MEMBER],
    editOthers: [OWNER],
    manage: [OWNER],
  },
  public: {
    view: [OWNER, MEMBER, STRANGER, INVITED],
    rate: [OWNER, MEMBER, STRANGER, INVITED],
    add: [OWNER],
    editOthers: [OWNER],
    manage: [OWNER],
  },
}

describe('access matrix', () => {
  for (const vis of ['private', 'public'] as const) {
    for (const who of [OWNER, MEMBER, STRANGER, INVITED]) {
      it(`${vis} list, user ${who}`, async () => {
        const w = await world(vis)
        const u = w.as(who)
        const allowed = (a: keyof (typeof MATRIX)['private']) => MATRIX[vis][a].includes(who)
        const expectAccess = (status: number, a: keyof (typeof MATRIX)['private']) =>
          expect([a, status < 300]).toEqual([a, allowed(a)])

        expectAccess((await u.get(`/lists/${w.pid}`)).status, 'view')
        expectAccess((await u.put(`/items/${w.item.id}/rating`, { score: 7 })).status, 'rate')
        expectAccess((await u.post(`/categories/${w.cat.id}/items`, { title: 'x' })).status, 'add')
        expectAccess((await u.post(`/lists/${w.pid}/categories`, { title: 'x' })).status, 'add')
        expectAccess((await u.patch(`/items/${w.item.id}`, { title: 'y' })).status, 'editOthers')
        expectAccess((await u.patch(`/categories/${w.cat.id}`, { title: 'y' })).status, 'editOthers')
        expectAccess((await u.patch(`/lists/${w.pid}`, { title: 'y' })).status, 'manage')
        expectAccess((await u.del(`/items/${w.item.id}`)).status, 'editOthers')
        expectAccess((await u.del(`/lists/${w.pid}`)).status, 'manage')
      })
    }
  }

  it('private list: stranger gets 403, missing list 404', async () => {
    const w = await world('private')
    expect((await w.as(STRANGER).get(`/lists/${w.pid}`)).status).toBe(403)
    expect((await w.as(STRANGER).get('/lists/nope')).status).toBe(404)
  })

  it('member edits and deletes only own items', async () => {
    const w = await world('private')
    const m = w.as(MEMBER)
    const own = (await m.post(`/categories/${w.cat.id}/items`, { title: 'моё' })).body
    expect((await m.patch(`/items/${own.id}`, { note: 'вкусно' })).status).toBe(200)
    expect((await m.del(`/items/${own.id}`)).status).toBe(200)
    expect((await m.del(`/categories/${w.cat.id}`)).status).toBe(403)
  })

  it('only a member can leave', () => {
    expect(['owner', 'member', 'invited', 'viewer', 'none'].filter(r => can(r as any, 'leave'))).toEqual(['member'])
  })

  it('hidden list is visible only to the owner', async () => {
    const w = await world('public')
    w.db.prepare('UPDATE lists SET is_hidden = 1').run()
    expect((await w.as(STRANGER).get(`/lists/${w.pid}`)).status).toBe(404)
    expect((await w.as(OWNER).get(`/lists/${w.pid}`)).status).toBe(200)
  })
})

describe('ratings', () => {
  it('public: author score excluded from the average, re-vote recalculates', async () => {
    const w = await world('public')
    await w.as(OWNER).put(`/items/${w.item.id}/rating`, { score: 10 })
    await w.as(STRANGER).put(`/items/${w.item.id}/rating`, { score: 6 })
    const r = await w.as(INVITED).put(`/items/${w.item.id}/rating`, { score: 7 })
    expect(r.body).toEqual({ my: 7, avg: 6.5, count: 2, author: 10 })
    await w.as(STRANGER).put(`/items/${w.item.id}/rating`, { score: 9 })
    const item = (await w.as(MEMBER).get(`/lists/${w.pid}`)).body.items[0]
    expect(item).toMatchObject({ my: null, avg: 8, count: 2, author: 10 })
    expect(item.scores).toBeUndefined() // голоса анонимны
  })

  it('private: everyone sees everyone by id, average over all raters', async () => {
    const w = await world('private')
    await w.as(OWNER).put(`/items/${w.item.id}/rating`, { score: 9 })
    await w.as(MEMBER).put(`/items/${w.item.id}/rating`, { score: 6 })
    const { body } = await w.as(MEMBER).get(`/lists/${w.pid}`)
    expect(body.items[0]).toMatchObject({ my: 6, avg: 7.5, count: 2, scores: { [OWNER]: 9, [MEMBER]: 6 } })
    expect(body.people.map((p: any) => p.id)).toEqual([OWNER, MEMBER])
  })

  it('removing a rating, validation', async () => {
    const w = await world('private')
    const o = w.as(OWNER)
    expect((await o.put(`/items/${w.item.id}/rating`, { score: 11 })).status).toBe(400)
    expect((await o.put(`/items/${w.item.id}/rating`, { score: 2.5 })).status).toBe(400)
    await o.put(`/items/${w.item.id}/rating`, { score: 3 })
    expect((await o.del(`/items/${w.item.id}/rating`)).body).toMatchObject({ my: null, avg: null, count: 0 })
  })

  it('visibility switch needs confirm; public → private drops strangers votes', async () => {
    const w = await world('public')
    for (const [id, score] of [[OWNER, 10], [MEMBER, 8], [STRANGER, 2]]) await w.as(id).put(`/items/${w.item.id}/rating`, { score })
    expect((await w.as(OWNER).patch(`/lists/${w.pid}`, { visibility: 'private' })).status).toBe(409)
    expect((await w.as(OWNER).patch(`/lists/${w.pid}`, { visibility: 'private', confirm: true })).status).toBe(200)
    const users = (w.db.prepare('SELECT user_id FROM ratings ORDER BY user_id').all() as any[]).map(r => r.user_id)
    expect(users).toEqual([OWNER, MEMBER])
  })
})

describe('lists', () => {
  it('mine/shared, invitations, counts, cascade delete', async () => {
    const w = await world('private')
    expect((await w.as(OWNER).get('/lists?scope=mine')).body).toMatchObject([{ public_id: w.pid, items: 1 }])
    expect((await w.as(MEMBER).get('/lists?scope=shared')).body).toMatchObject([{ public_id: w.pid, status: 'active' }])
    expect((await w.as(INVITED).get('/lists?scope=shared')).body).toMatchObject([{ status: 'invited' }])
    await w.as(OWNER).del(`/lists/${w.pid}`)
    expect(w.db.prepare('SELECT COUNT(*) n FROM items').get()).toEqual({ n: 0 })
  })

  it('item cannot move to a category of another list', async () => {
    const w = await world('private')
    const other = (await w.as(OWNER).post('/lists', { title: 'Другой' })).body.public_id
    const cat2 = (await w.as(OWNER).post(`/lists/${other}/categories`, { title: 'c' })).body
    expect((await w.as(OWNER).patch(`/items/${w.item.id}`, { category_id: cat2.id })).status).toBe(400)
  })

  it('validates input', async () => {
    const { as } = setup()
    expect((await as(1).post('/lists', { title: '   ' })).status).toBe(400)
    expect((await as(1).post('/lists', { title: 'x'.repeat(101) })).status).toBe(400)
    expect((await as(1).post('/lists', { title: 'ok', visibility: 'secret' })).status).toBe(400)
  })
})
