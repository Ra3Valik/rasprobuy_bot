import { describe, expect, it, vi } from 'vitest'
import { setup, tgCalls } from './helpers.ts'

const A = 1, B = 2, C = 3

const sent = (chatId: number) => tgCalls.filter(c => c.method === 'sendMessage' && c.body.chat_id === chatId)
const flush = () => new Promise(r => setTimeout(r)) // notify отправляется без ожидания

async function befriend(t: ReturnType<typeof setup>, a: number, b: number) {
  const { link } = (await t.as(a).post('/friends/invite')).body
  await t.start(b, `/start ${link.split('start=')[1]}`)
  await t.press(b, `fa:${a}`)
}

describe('friends', () => {
  it('invite link → request in bot → accept → both see each other', async () => {
    const t = setup()
    const { link } = (await t.as(A).post('/friends/invite')).body
    expect(link).toMatch(/^https:\/\/t\.me\/test_bot\?start=f_[\w-]{16}$/)

    await t.start(B, `/start ${link.split('start=')[1]}`)
    const req = sent(B)[0].body
    expect(req.text).toContain('U1 хочет добавить вас в друзья')
    expect(req.reply_markup.inline_keyboard[0][0].callback_data).toBe(`fa:${A}`)
    expect((await t.as(B).get('/friends')).body.incoming).toMatchObject([{ id: A }])
    expect((await t.as(A).get('/friends')).body.outgoing).toMatchObject([{ id: B }])

    await t.press(B, `fa:${A}`)
    await flush()
    expect(tgCalls.find(c => c.method === 'answerCallbackQuery')?.body.text).toContain('друзья')
    expect(tgCalls.find(c => c.method === 'editMessageText')?.body.reply_markup).toBeUndefined() // кнопки убраны
    expect(sent(A)[0].body.text).toContain('U2 теперь у вас в друзьях')
    expect((await t.as(A).get('/friends')).body).toMatchObject({ friends: [{ id: B }], incoming: [], outgoing: [] })
  })

  it('own link, expired link, already friends', async () => {
    const t = setup()
    const token = (await t.as(A).post('/friends/invite')).body.link.split('start=')[1]
    await t.start(A, `/start ${token}`)
    expect(sent(A)[0].body.text).toContain('собственная ссылка')
    t.db.prepare('UPDATE friend_invites SET expires_at = 0').run()
    await t.start(B, `/start ${token}`)
    expect(sent(B)[0].body.text).toContain('устарела')
    await befriend(t, A, B)
    tgCalls.length = 0
    const again = (await t.as(A).post('/friends/invite')).body.link.split('start=')[1]
    await t.start(B, `/start ${again}`)
    expect(sent(B)[0].body.text).toContain('уже друзья')
  })

  it('counter request accepts at once; decline and remove', async () => {
    const t = setup()
    const tokenA = (await t.as(A).post('/friends/invite')).body.link.split('start=')[1]
    const tokenB = (await t.as(B).post('/friends/invite')).body.link.split('start=')[1]
    await t.start(B, `/start ${tokenA}`) // запрос от A ждёт подтверждения B
    await t.start(A, `/start ${tokenB}`) // A сам открыл ссылку B — это и есть согласие
    expect((await t.as(B).get('/friends')).body.friends).toMatchObject([{ id: A }])

    await t.as(A).del(`/friends/${B}`)
    expect((await t.as(B).get('/friends')).body.friends).toEqual([])

    const tokenC = (await t.as(C).post('/friends/invite')).body.link.split('start=')[1]
    await t.start(A, `/start ${tokenC}`)
    await t.press(A, `fd:${C}`)
    expect((await t.as(C).get('/friends')).body.outgoing).toEqual([])
  })

  it('user who blocked the bot gets notify = 0, operation still succeeds', async () => {
    const t = setup()
    await t.as(A).get('/me')
    vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ ok: false, error_code: 403, description: 'Forbidden: bot was blocked by the user' })))
    const token = (await t.as(A).post('/friends/invite')).body.link.split('start=')[1]
    await t.start(B, `/start ${token}`)
    await t.press(B, `fa:${A}`) // уведомление A упадёт с 403
    await flush()
    expect((await t.as(A).get('/friends')).body.friends).toMatchObject([{ id: B }])
    expect(t.db.prepare('SELECT notify FROM users WHERE id = ?').get(A)).toEqual({ notify: 0 })
  })
})

describe('list members', () => {
  async function world() {
    const t = setup()
    await befriend(t, A, B)
    await t.as(C).get('/me')
    const pid = (await t.as(A).post('/lists', { title: 'Сыры' })).body.public_id
    const cat = (await t.as(A).post(`/lists/${pid}/categories`, { title: 'Твёрдые' })).body
    const item = (await t.as(A).post(`/categories/${cat.id}/items`, { title: 'Пармезан' })).body
    tgCalls.length = 0
    return { ...t, pid, item }
  }

  it('only friends can be invited; access after accepting', async () => {
    const w = await world()
    expect((await w.as(A).post(`/lists/${w.pid}/members`, { userId: C })).status).toBe(403) // не друг
    expect((await w.as(A).post(`/lists/${w.pid}/members`, { userId: B })).status).toBe(200)
    expect((await w.as(A).post(`/lists/${w.pid}/members`, { userId: B })).status).toBe(409)
    await flush()
    const note = sent(B)[0].body
    expect(note.text).toContain('приглашает вас в закрытый список «Сыры»')
    expect(note.reply_markup.inline_keyboard[0].map((b: any) => b.callback_data)).toEqual([`la:${w.pid}`, `ld:${w.pid}`])

    expect((await w.as(B).get(`/lists/${w.pid}`)).status).toBe(403)
    expect((await w.as(B).get('/lists?scope=shared')).body).toMatchObject([{ public_id: w.pid, status: 'invited' }])
    expect((await w.as(B).post(`/lists/${w.pid}/accept`)).status).toBe(200)
    const list = (await w.as(B).get(`/lists/${w.pid}`)).body
    expect(list.role).toBe('member')
    expect(list.members).toMatchObject([{ id: B, status: 'active' }])
  })

  it('accept and decline from the bot buttons', async () => {
    const w = await world()
    await w.as(A).post(`/lists/${w.pid}/members`, { userId: B })
    await w.press(B, `ld:${w.pid}`)
    expect((await w.as(A).get(`/lists/${w.pid}`)).body.members).toEqual([])
    await w.as(A).post(`/lists/${w.pid}/members`, { userId: B })
    await w.press(B, `la:${w.pid}`)
    expect((await w.as(B).get(`/lists/${w.pid}`)).status).toBe(200)
    expect(tgCalls.at(-1)?.body.reply_markup.inline_keyboard[0][0].web_app.url).toBe(`https://x/?list=${w.pid}`)
  })

  it('cannot invite into a public list', async () => {
    const w = await world()
    await w.as(A).patch(`/lists/${w.pid}`, { visibility: 'public', confirm: true })
    expect((await w.as(A).post(`/lists/${w.pid}/members`, { userId: B })).status).toBe(400)
  })

  it('leave and kick remove ratings; unfriending keeps membership', async () => {
    const w = await world()
    await w.as(A).post(`/lists/${w.pid}/members`, { userId: B })
    await w.as(B).post(`/lists/${w.pid}/accept`)
    await w.as(B).put(`/items/${w.item.id}/rating`, { score: 8 })

    await w.as(A).del(`/friends/${B}`)
    expect((await w.as(B).get(`/lists/${w.pid}`)).status).toBe(200)

    expect((await w.as(A).del(`/lists/${w.pid}/members/${A}`)).status).toBe(403) // владелец не выходит
    expect((await w.as(B).del(`/lists/${w.pid}/members/${B}`)).status).toBe(200)
    expect((await w.as(B).get(`/lists/${w.pid}`)).status).toBe(403)
    expect(w.db.prepare('SELECT COUNT(*) n FROM ratings').get()).toEqual({ n: 0 })
  })

  it('owner kicks a member; member cannot kick others', async () => {
    const w = await world()
    await befriend(w, A, C)
    for (const id of [B, C]) {
      await w.as(A).post(`/lists/${w.pid}/members`, { userId: id })
      await w.as(id).post(`/lists/${w.pid}/accept`)
    }
    expect((await w.as(B).del(`/lists/${w.pid}/members/${C}`)).status).toBe(403)
    expect((await w.as(A).del(`/lists/${w.pid}/members/${C}`)).status).toBe(200)
    expect((await w.as(C).get(`/lists/${w.pid}`)).status).toBe(403)
  })
})
