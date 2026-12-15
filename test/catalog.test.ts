import { beforeEach, describe, expect, it } from 'vitest'
import { setup, tgCalls } from './helpers.ts'

const ADMIN = 100, A = 1, B = 2, C = 3
const flush = () => new Promise(r => setTimeout(r))

beforeEach(() => {
  process.env.ADMIN_IDS = `${ADMIN}, 999`
})

async function world() {
  const t = setup()
  for (const id of [ADMIN, B, C]) await t.as(id).get('/me')
  const mk = async (who: number, title: string, visibility = 'public') => (await t.as(who).post('/lists', { title, visibility })).body.public_id
  const cakes = await mk(A, 'Торты Москвы')
  const coffee = await mk(B, 'Кофейни')
  const secret = await mk(A, 'Тайные торты', 'private')
  // голоса делают «Кофейни» популярнее
  const cat = (await t.as(B).post(`/lists/${coffee}/categories`, { title: 'c' })).body
  const item = (await t.as(B).post(`/categories/${cat.id}/items`, { title: 'i' })).body
  for (const id of [A, C]) await t.as(id).put(`/items/${item.id}/rating`, { score: 8 })
  tgCalls.length = 0
  return { ...t, cakes, coffee, secret }
}

const titles = (body: any) => body.lists.map((l: any) => l.title)

describe('catalog', () => {
  it('shows only public lists, newest first, with author and votes', async () => {
    const w = await world()
    const { body } = await w.as(C).get('/catalog')
    expect(titles(body)).toEqual(['Кофейни', 'Торты Москвы'])
    expect(body.lists[0]).toMatchObject({ owner_name: 'U2', items: 1, votes: 2 })
    expect(body.lists[0].id).toBeUndefined()
    expect(body.next).toBeNull()
  })

  it('popular sort and case-insensitive cyrillic search by title and author', async () => {
    const w = await world()
    w.db.prepare("UPDATE lists SET updated_at = 2000000000 WHERE public_id = ?").run(w.cakes)
    expect(titles((await w.as(C).get('/catalog?sort=new')).body)).toEqual(['Торты Москвы', 'Кофейни'])
    expect(titles((await w.as(C).get('/catalog?sort=popular')).body)).toEqual(['Кофейни', 'Торты Москвы'])
    expect(titles((await w.as(C).get(`/catalog?q=${encodeURIComponent('ТОРТЫ')}`)).body)).toEqual(['Торты Москвы'])
    expect(titles((await w.as(C).get('/catalog?q=u2')).body)).toEqual(['Кофейни'])
    expect(titles((await w.as(C).get('/catalog?q=%25')).body)).toEqual([]) // % ищется буквально
  })

  it('paginates with a cursor without gaps or repeats', async () => {
    const t = setup()
    for (let i = 0; i < 45; i++) await t.as(1).post('/lists', { title: `L${i}`, visibility: 'public' })
    t.db.prepare('UPDATE lists SET updated_at = 1000').run() // одинаковое время: порядок держится на id
    const seen: string[] = []
    let cursor = ''
    for (let page = 0; page < 5; page++) {
      const { body } = await t.as(2).get(`/catalog${cursor ? `?cursor=${body0(cursor)}` : ''}`)
      seen.push(...titles(body))
      if (!body.next) break
      cursor = body.next
    }
    expect(seen).toHaveLength(45)
    expect(new Set(seen).size).toBe(45)
    expect((await t.as(2).get('/catalog?cursor=abc')).status).toBe(400)
  })
})

const body0 = encodeURIComponent

describe('reports and moderation', () => {
  it('report notifies admins; hide removes the list from catalog and strangers', async () => {
    const w = await world()
    expect((await w.as(C).post(`/lists/${w.cakes}/report`, { reason: 'спам' })).status).toBe(200)
    expect((await w.as(C).post(`/lists/${w.cakes}/report`, { reason: 'ещё раз' })).status).toBe(200) // дубль молча
    await flush()
    const notes = tgCalls.filter(c => c.method === 'sendMessage')
    expect(notes.map(n => n.body.chat_id)).toEqual([ADMIN]) // 999 нет в базе — пропускаем; дубль не уведомляет
    expect(notes[0].body.text).toContain('Жалоба на список «Торты Москвы»')
    expect(notes[0].body.text).toContain('спам')
    expect(notes[0].body.reply_markup.inline_keyboard[0].map((b: any) => b.callback_data)).toEqual([`rh:${w.cakes}`, `ri:${w.cakes}`])

    await w.press(C, `rh:${w.cakes}`) // не админ
    expect(titles((await w.as(B).get('/catalog')).body)).toContain('Торты Москвы')

    await w.press(ADMIN, `rh:${w.cakes}`)
    expect(titles((await w.as(B).get('/catalog')).body)).toEqual(['Кофейни'])
    expect((await w.as(B).get(`/lists/${w.cakes}`)).status).toBe(404)
    const own = (await w.as(A).get(`/lists/${w.cakes}`)).body
    expect(own.list.hidden).toBe(true)
    expect(w.db.prepare('SELECT COUNT(*) n FROM reports').get()).toEqual({ n: 0 })
  })

  it('ignore closes reports and keeps the list; new reports notify again', async () => {
    const w = await world()
    await w.as(C).post(`/lists/${w.cakes}/report`, {})
    await w.press(ADMIN, `ri:${w.cakes}`)
    expect(titles((await w.as(B).get('/catalog')).body)).toContain('Торты Москвы')
    tgCalls.length = 0
    await w.as(C).post(`/lists/${w.cakes}/report`, {})
    await flush()
    expect(tgCalls.filter(c => c.method === 'sendMessage')).toHaveLength(1)
  })

  it('cannot report own, private or missing lists', async () => {
    const w = await world()
    expect((await w.as(A).post(`/lists/${w.cakes}/report`, {})).status).toBe(400)
    expect((await w.as(C).post(`/lists/${w.secret}/report`, {})).status).toBe(404)
    expect((await w.as(C).post('/lists/nope/report', {})).status).toBe(404)
  })

  it('banned owner lists disappear from catalog', async () => {
    const w = await world()
    w.db.prepare('UPDATE users SET is_banned = 1 WHERE id = ?').run(B)
    expect(titles((await w.as(C).get('/catalog')).body)).toEqual(['Торты Москвы'])
  })
})
