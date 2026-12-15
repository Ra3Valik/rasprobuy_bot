import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { checkImageUrl, imageUrl } from '../src/core/images.ts'
import { authHeader, setup } from './helpers.ts'

let calls: { method: string; body: any }[]
let nextMessageId: number

// Заглушка Bot API: sendPhoto, getFile, deleteMessage и скачивание файла
function fakeTelegram(url: string, init?: RequestInit) {
  const json = (result: unknown) => new Response(JSON.stringify({ ok: true, result }))
  if (url.includes('/file/bot')) return new Response(new Uint8Array([0xff, 0xd8, 0xff]))
  const method = url.split('/').pop()!
  calls.push({ method, body: init?.body instanceof FormData ? Object.fromEntries(init.body) : JSON.parse(String(init?.body)) })
  if (method === 'sendPhoto') {
    const id = nextMessageId++
    return json({ message_id: id, photo: [{ file_id: 'small' }, { file_id: `big${id}`, file_unique_id: `u${id}` }] })
  }
  if (method === 'getFile') return json({ file_path: 'photos/file_1.jpg' })
  return json(true)
}

beforeEach(() => {
  calls = []
  nextMessageId = 77
  process.env.IMG_SECRET = 'img-secret'
  process.env.STORAGE_CHAT_ID = '-100500'
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => fakeTelegram(url, init)))
})
afterEach(() => vi.unstubAllGlobals())

const jpeg = (bytes = 10, type = 'image/jpeg') => new File([new Uint8Array(bytes)], 'p.jpg', { type })

async function world() {
  const t = setup()
  const o = t.as(1)
  const { public_id: pid } = (await o.post('/lists', { title: 'L' })).body
  const cat = (await o.post(`/lists/${pid}/categories`, { title: 'C' })).body
  const item = (await o.post(`/categories/${cat.id}/items`, { title: 'I' })).body
  const upload = (file: File, user = 1) => {
    const form = new FormData()
    form.set('image', file)
    return t.req(`/api/items/${item.id}/image`, { method: 'POST', headers: authHeader(user), body: form })
  }
  const image = async () => (await o.get(`/lists/${pid}`)).body.items[0].image as string | null
  return { ...t, pid, cat, item, upload, image }
}

describe('images', () => {
  it('upload stores the biggest size and serves it via signed url', async () => {
    const w = await world()
    expect(await w.image()).toBeNull()
    const r = await w.upload(jpeg())
    expect(r.status).toBe(200)
    expect(calls[0]).toMatchObject({ method: 'sendPhoto', body: { chat_id: '-100500' } })
    expect(w.db.prepare('SELECT image_file_id, image_unique_id, image_message_id FROM items').get()).toEqual({
      image_file_id: 'big77',
      image_unique_id: 'u77',
      image_message_id: 77,
    })

    const url = (await w.image())!
    const img = await w.req(`/${url}`)
    expect(img.status).toBe(200)
    expect(img.headers.get('cache-control')).toBe('private, max-age=86400')
    expect(new Uint8Array(await img.arrayBuffer())).toEqual(new Uint8Array([0xff, 0xd8, 0xff]))
    await w.req(`/${url}`)
    expect(calls.filter(c => c.method === 'getFile')).toHaveLength(1) // file_path из кэша

    expect((await w.req(`/${url.replace(/sig=./, 'sig=x')}`)).status).toBe(404)
  })

  it('replacing and removing an image deletes the old message', async () => {
    const w = await world()
    await w.upload(jpeg())
    await w.upload(jpeg())
    expect(calls.find(c => c.method === 'deleteMessage')?.body).toEqual({ chat_id: '-100500', message_id: 77 })
    const del = await w.req(`/api/items/${w.item.id}/image`, { method: 'DELETE', headers: authHeader(1) })
    expect(del.status).toBe(200)
    expect(calls.filter(c => c.method === 'deleteMessage').map(c => c.body.message_id)).toEqual([77, 78])
    expect(await w.image()).toBeNull()
  })

  it('deleting a list deletes stored images', async () => {
    const w = await world()
    await w.upload(jpeg())
    await w.as(1).del(`/lists/${w.pid}`)
    expect(calls.filter(c => c.method === 'deleteMessage').map(c => c.body.message_id)).toEqual([77])
  })

  it('rejects wrong type, oversize and strangers', async () => {
    const w = await world()
    expect((await w.upload(jpeg(10, 'image/gif'))).status).toBe(400)
    expect((await w.upload(jpeg(1024 * 1024 + 1))).status).toBe(400)
    expect((await w.upload(jpeg(), 2)).status).toBe(403)
    expect(calls).toHaveLength(0)
  })
})

describe('signed url', () => {
  it('valid until the end of the day, stable within it', () => {
    const morning = Date.UTC(2026, 11, 15, 8)
    const evening = Date.UTC(2026, 11, 15, 22)
    expect(imageUrl(5, 'u', morning)).toBe(imageUrl(5, 'u', evening))
    const [, exp, sig] = imageUrl(5, 'u', morning)!.match(/exp=(\d+)&sig=(.+)$/)!
    expect(Number(exp)).toBe(Date.UTC(2026, 11, 16) / 1000)
    expect(checkImageUrl(5, 'u', Number(exp), sig, evening)).toBe(true)
    expect(checkImageUrl(5, 'u', Number(exp), sig, Date.UTC(2026, 11, 16, 0, 0, 1))).toBe(false)
    expect(checkImageUrl(5, 'other', Number(exp), sig, evening)).toBe(false) // картинку заменили
  })
})

describe('image by url', () => {
  it('only Wikimedia links, Telegram downloads by url', async () => {
    const t = setup()
    const a = t.as(1)
    const { public_id } = (await a.post('/lists', { title: 'L' })).body
    const cat = (await a.post(`/lists/${public_id}/categories`, { title: 'C' })).body.id
    const item = (await a.post(`/categories/${cat}/items`, { title: 'I' })).body.id
    expect((await a.post(`/items/${item}/image-url`, { url: 'https://evil.example/x.jpg' })).status).toBe(400)
    expect((await t.as(2).post(`/items/${item}/image-url`, { url: 'https://upload.wikimedia.org/a.jpg' })).status).toBe(403)
    calls.length = 0
    await a.post(`/items/${item}/image-url`, { url: 'https://upload.wikimedia.org/a.jpg' })
    const call = calls.find(c => c.method === 'sendPhoto')!
    expect(call.body.photo).toBe('https://upload.wikimedia.org/a.jpg')
  })
})
