import { Hono, type Context } from 'hono'
import { serveStatic } from '@hono/node-server/serve-static'
import type { DB } from './db.ts'
import { checkInitData } from './auth.ts'
import { deleteUser, setLang, upsertUser, type User } from './core/users.ts'
import { alertError } from './core/admin.ts'
import { handleUpdate } from './bot/index.ts'
import { TgError } from './telegram.ts'
import { AppError } from './core/errors.ts'
import * as L from './core/lists.ts'
import * as M from './core/members.ts'
import * as F from './core/friends.ts'
import { catalog } from './core/catalog.ts'
import { report } from './core/reports.ts'
import { setRating } from './core/ratings.ts'
import { addComment, commentsOf, deleteComment } from './core/comments.ts'
import { proxyImage, removeImage, setImage } from './core/images.ts'
import { LIMITS } from './limits.ts'
import { bodyLimit } from 'hono/body-limit'
import * as S from './schemas.ts'
import * as v from 'valibot'

async function body<T extends v.GenericSchema>(c: Context, schema: T): Promise<v.InferOutput<T>> {
  const r = v.safeParse(schema, await c.req.json().catch(() => undefined))
  if (!r.success) throw new AppError(400, 'bad_request', `${v.getDotPath(r.issues[0]) ?? 'body'}: ${r.issues[0].message}`)
  return r.output
}

export type Cfg = { db: DB; botToken: string; webhookSecret: string; botUsername: string; appName: string; rateLimit?: number }
type Env = { Variables: { user: User } }

export const fail = (c: Context, status: 400 | 401 | 403 | 404 | 409 | 429 | 500 | 502, code: string, message = code) =>
  c.json({ error: { code, message } }, status)

// время запуска процесса в /health: по нему деплой проверяет, что сервер действительно перезапустился
const STARTED = Date.now()
// SHA коммита подставляет esbuild при сборке в CI (--define в deploy.yml)
const VERSION = process.env.BUILD_SHA || 'dev'

export function createApp(cfg: Cfg) {
  const app = new Hono<Env>()

  app.onError((e, c) => {
    if (e instanceof AppError) return fail(c, e.status, e.code, e.message)
    // клиент оборвал соединение, не дослав тело (закрыл приложение, пропала сеть): не сбой сервера, админам не шлём
    if (e.message === 'aborted' && (e as NodeJS.ErrnoException).code === 'ECONNRESET') {
      console.warn(`client aborted: ${c.req.method} ${c.req.path}`)
      return fail(c, 400, 'aborted')
    }
    alertError(`${c.req.method} ${c.req.path}`, e)
    if (e instanceof TgError) return fail(c, 502, 'telegram')
    return fail(c, 500, 'internal')
  })

  app.get('/health', c => {
    // читаем настоящую таблицу: SELECT 1 не трогает файл базы. Сбой уходит в onError: 500 и тревога админам
    cfg.db.prepare('SELECT id FROM users LIMIT 1').get()
    return c.text(`ok ${STARTED} ${VERSION}`)
  })

  // без авторизации: доступ даёт подпись в ссылке
  app.get('/img/:id', c => proxyImage(cfg.db, Number(c.req.param('id')), Number(c.req.query('exp')), c.req.query('sig') ?? ''))

  app.post('/bot/webhook', async c => {
    if (c.req.header('x-telegram-bot-api-secret-token') !== cfg.webhookSecret) return c.text('forbidden', 403)
    // ошибка обработки не должна заставлять Telegram слать апдейт повторно
    await handleUpdate(await c.req.json(), cfg).catch(e => alertError('bot', e))
    return c.text('ok')
  })

  // ponytail: счётчики в памяти процесса, Map растёт по числу пользователей за минуту; обнуляется при рестарте
  const hits = new Map<number, { n: number; until: number }>()
  const rateLimit = cfg.rateLimit ?? LIMITS.requestsPerMinute

  const api = new Hono<Env>()
  api.use(async (c, next) => {
    c.header('Cache-Control', 'no-store')
    const auth = c.req.header('authorization') ?? ''
    const tgUser = auth.startsWith('tma ') ? checkInitData(auth.slice(4), cfg.botToken) : null
    if (!tgUser) return fail(c, 401, 'unauthorized')
    const user = upsertUser(cfg.db, tgUser)
    if (user.is_banned) return fail(c, 403, 'banned')
    const now = Date.now()
    const h = hits.get(user.id)
    if (!h || h.until < now) {
      if (hits.size > 10_000) hits.clear()
      hits.set(user.id, { n: 1, until: now + 60_000 })
    } else if (++h.n > rateLimit) return fail(c, 429, 'rate_limited')
    c.set('user', user)
    await next()
  })
  const db = cfg.db
  const uid = (c: Context<Env>) => c.get('user').id
  const id = (c: Context) => Number(c.req.param('id'))
  const ok = (c: Context) => c.json({ ok: true })

  // bot нужен клиенту для ссылок «Поделиться»: t.me/<username>/<app>?startapp=…
  api.get('/me', c => c.json({ ...c.get('user'), bot: { username: cfg.botUsername, app: cfg.appName } }))
  api.patch('/me', async c => (setLang(db, uid(c), (await body(c, S.Me)).lang), ok(c)))
  api.delete('/me', c => (deleteUser(db, uid(c)), ok(c)))

  api.post('/lists/:pid/members', async c => (M.inviteMember(db, c.req.param('pid'), uid(c), (await body(c, S.Member)).userId), ok(c)))
  api.post('/lists/:pid/accept', c => (M.acceptList(db, c.req.param('pid'), uid(c)), ok(c)))
  api.post('/lists/:pid/decline', c => (M.declineList(db, c.req.param('pid'), uid(c)), ok(c)))
  api.delete('/lists/:pid/members/:userId', c => (M.removeMember(db, c.req.param('pid'), uid(c), Number(c.req.param('userId'))), ok(c)))

  api.get('/catalog', c => {
    const sort = c.req.query('sort') === 'popular' ? 'popular' : 'new'
    return c.json(catalog(db, { q: c.req.query('q')?.slice(0, LIMITS.title), sort, cursor: c.req.query('cursor') }))
  })
  api.post('/lists/:pid/report', async c => (report(db, c.req.param('pid'), uid(c), (await body(c, S.Report)).reason), ok(c)))

  api.get('/friends',c => c.json(F.listFriends(db, uid(c))))
  api.post('/friends/invite', c => c.json({ link: `https://t.me/${cfg.botUsername}?start=f_${F.createInvite(db, uid(c))}` }))
  api.post('/friends/:userId/accept', c => (F.acceptFriend(db, uid(c), Number(c.req.param('userId'))), ok(c)))
  api.delete('/friends/:userId', c => (F.removeFriend(db, uid(c), Number(c.req.param('userId'))), ok(c)))

  api.get('/lists', c => c.json(L.myLists(db, uid(c), c.req.query('scope') === 'shared' ? 'shared' : 'mine')))
  api.post('/lists', async c => c.json(L.createList(db, uid(c), await body(c, S.List)), 201))
  api.get('/lists/:pid', c => c.json(L.getList(db, c.req.param('pid'), uid(c))))
  api.patch('/lists/:pid', async c => (L.updateList(db, c.req.param('pid'), uid(c), await body(c, S.ListPatch)), ok(c)))
  api.delete('/lists/:pid', c => (L.deleteList(db, c.req.param('pid'), uid(c)), ok(c)))

  api.post('/lists/:pid/categories', async c => c.json(L.createCategory(db, c.req.param('pid'), uid(c), await body(c, S.Category)), 201))
  api.patch('/categories/:id', async c => (L.updateCategory(db, id(c), uid(c), await body(c, S.CategoryPatch)), ok(c)))
  api.delete('/categories/:id', c => (L.deleteCategory(db, id(c), uid(c)), ok(c)))

  api.post('/categories/:id/items', async c => c.json(L.createItem(db, id(c), uid(c), await body(c, S.Item)), 201))
  api.patch('/items/:id', async c => (L.updateItem(db, id(c), uid(c), await body(c, S.ItemPatch)), ok(c)))
  api.delete('/items/:id', c => (L.deleteItem(db, id(c), uid(c)), ok(c)))

  api.post('/items/:id/image', bodyLimit({ maxSize: LIMITS.imageBytes + 64 * 1024, onError: c => fail(c, 400, 'image_too_large') }), async c => {
    const file = (await c.req.parseBody()).image
    if (!(file instanceof File)) throw new AppError(400, 'bad_request', 'image: file expected')
    return c.json(await setImage(db, id(c), uid(c), file))
  })
  api.post('/items/:id/image-url', async c => c.json(await setImage(db, id(c), uid(c), (await body(c, S.ImageUrl)).url)))
  api.delete('/items/:id/image', c => (removeImage(db, id(c), uid(c)), ok(c)))

  api.put('/items/:id/rating', async c => c.json(setRating(db, id(c), uid(c), (await body(c, S.Rating)).score)))
  api.delete('/items/:id/rating', c => c.json(setRating(db, id(c), uid(c), null)))

  api.get('/items/:id/comments', c => c.json(commentsOf(db, id(c), uid(c))))
  api.post('/items/:id/comments', async c => c.json(addComment(db, id(c), uid(c), (await body(c, S.Comment)).text), 201))
  api.delete('/comments/:id', c => c.json(deleteComment(db, id(c), uid(c))))

  api.notFound(c => fail(c, 404, 'not_found'))
  app.route('/api', api)

  app.use('/*', serveStatic({ root: './dist/web' }))
  return app
}
