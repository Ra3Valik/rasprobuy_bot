import { randomBytes } from 'node:crypto'
import { tx, type DB } from '../db.ts'
import { LIMITS } from '../limits.ts'
import { AppError } from './errors.ts'
import { authorize, canEditItem, listByCategory, listByItem, listByPid, type ListRow } from './access.ts'
import { emptyRating, people, ratingsFor } from './ratings.ts'
import { dropImages, imageUrl } from './images.ts'
import { members } from './members.ts'

const now = () => Math.floor(Date.now() / 1000)
const count = (db: DB, sql: string, ...args: (string | number)[]) => (db.prepare(sql).get(...args) as { n: number }).n
const touch = (db: DB, listId: number) => db.prepare('UPDATE lists SET updated_at = ? WHERE id = ?').run(now(), listId)
const orNull = (s: string | null | undefined) => (s ? s : null)

export type ListIn = { title: string; description?: string | null; visibility: 'public' | 'private' }
export type ListPatch = Partial<ListIn> & { confirm?: boolean }
export type CategoryIn = { title?: string; emoji?: string | null; position?: number }
export type ItemIn = { title?: string; note?: string | null; category_id?: number }

// ---------- списки ----------

export function createList(db: DB, userId: number, d: ListIn) {
  if (count(db, 'SELECT COUNT(*) n FROM lists WHERE owner_id = ?', userId) >= LIMITS.listsPerUser)
    throw new AppError(409, 'limit')
  const pid = randomBytes(8).toString('base64url').slice(0, 10)
  const t = now()
  db.prepare(
    'INSERT INTO lists (public_id, owner_id, title, description, visibility, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
  ).run(pid, userId, d.title, orNull(d.description), d.visibility, t, t)
  return { public_id: pid }
}

export function myLists(db: DB, userId: number, scope: 'mine' | 'shared') {
  const select = `SELECT l.public_id, l.title, l.visibility, l.updated_at, u.id owner_id, u.first_name owner_name,
      (SELECT COUNT(*) FROM items i WHERE i.list_id = l.id) items`
  if (scope === 'mine')
    return db.prepare(`${select} FROM lists l JOIN users u ON u.id = l.owner_id WHERE l.owner_id = ? ORDER BY l.updated_at DESC`).all(userId)
  // приглашения тоже здесь, со status = 'invited'
  return db
    .prepare(
      `${select}, m.status FROM list_members m JOIN lists l ON l.id = m.list_id JOIN users u ON u.id = l.owner_id
       WHERE m.user_id = ? AND l.visibility = 'private' ORDER BY m.status DESC, l.updated_at DESC`,
    )
    .all(userId)
}

export function getList(db: DB, pid: string, userId: number) {
  const list = listByPid(db, pid)
  const role = authorize(db, list, userId, 'view')
  const l = list!
  const owner = db.prepare('SELECT id, first_name FROM users WHERE id = ?').get(l.owner_id)
  const categories = db.prepare('SELECT id, title, emoji, position FROM categories WHERE list_id = ? ORDER BY position, id').all(l.id)
  const ratings = ratingsFor(db, l, userId)
  const items = (
    db
      .prepare(
        `SELECT id, category_id, title, note, created_by, created_at, updated_at, image_unique_id,
           (SELECT COUNT(*) FROM comments WHERE item_id = items.id) comments
         FROM items WHERE list_id = ? ORDER BY id`,
      )
      .all(l.id) as { id: number; image_unique_id: string | null }[]
  ).map(({ image_unique_id, ...i }) => ({ ...i, image: imageUrl(i.id, image_unique_id), ...(ratings.get(i.id) ?? emptyRating(l)) }))
  return {
    list: { public_id: l.public_id, title: l.title, description: l.description, visibility: l.visibility, owner, hidden: !!l.is_hidden },
    role,
    people: l.visibility === 'private' ? people(db, l) : undefined,
    members: l.visibility === 'private' ? members(db, l) : undefined,
    categories,
    items,
  }
}

export function updateList(db: DB, pid: string, userId: number, p: ListPatch) {
  const list = listByPid(db, pid)
  authorize(db, list, userId, 'manage')
  const l = list!
  const visibility = p.visibility ?? l.visibility
  if (visibility !== l.visibility && !p.confirm) throw new AppError(409, 'confirm_required')
  tx(db, () => {
    // открытый → закрытый: голоса посторонних удаляются
    if (visibility === 'private' && l.visibility === 'public')
      db.prepare(
        `DELETE FROM ratings WHERE item_id IN (SELECT id FROM items WHERE list_id = ?) AND user_id <> ?
         AND user_id NOT IN (SELECT user_id FROM list_members WHERE list_id = ? AND status = 'active')`,
      ).run(l.id, l.owner_id, l.id)
    db.prepare('UPDATE lists SET title = ?, description = ?, visibility = ?, updated_at = ? WHERE id = ?').run(
      p.title ?? l.title,
      p.description === undefined ? l.description : orNull(p.description),
      visibility,
      now(),
      l.id,
    )
  })
}

export function deleteList(db: DB, pid: string, userId: number) {
  const list = listByPid(db, pid)
  authorize(db, list, userId, 'manage')
  const images = imagesWhere(db, 'list_id = ?', list!.id)
  db.prepare('DELETE FROM lists WHERE id = ?').run(list!.id)
  dropImages(images)
}

// ---------- категории ----------

export function createCategory(db: DB, pid: string, userId: number, d: CategoryIn) {
  const list = listByPid(db, pid)
  authorize(db, list, userId, 'add')
  const l = list!
  if (count(db, 'SELECT COUNT(*) n FROM categories WHERE list_id = ?', l.id) >= LIMITS.categoriesPerList)
    throw new AppError(409, 'limit')
  const row = db
    .prepare(
      `INSERT INTO categories (list_id, title, emoji, position, created_at)
       VALUES (?, ?, ?, (SELECT COALESCE(MAX(position) + 1, 0) FROM categories WHERE list_id = ?), ?)
       RETURNING id, title, emoji, position`,
    )
    .get(l.id, d.title!, orNull(d.emoji), l.id, now())
  touch(db, l.id)
  return row
}

export function updateCategory(db: DB, id: number, userId: number, p: CategoryIn) {
  const list = listByCategory(db, id)
  authorize(db, list, userId, 'editCategory')
  const c = db.prepare('SELECT title, emoji, position FROM categories WHERE id = ?').get(id) as Required<CategoryIn>
  db.prepare('UPDATE categories SET title = ?, emoji = ?, position = ? WHERE id = ?').run(
    p.title ?? c.title,
    p.emoji === undefined ? c.emoji : orNull(p.emoji),
    p.position ?? c.position,
    id,
  )
  touch(db, list!.id)
}

export function deleteCategory(db: DB, id: number, userId: number) {
  const list = listByCategory(db, id)
  authorize(db, list, userId, 'editCategory')
  const images = imagesWhere(db, 'category_id = ?', id)
  db.prepare('DELETE FROM categories WHERE id = ?').run(id)
  dropImages(images)
  touch(db, list!.id)
}

// ---------- варианты ----------

export function createItem(db: DB, categoryId: number, userId: number, d: ItemIn) {
  const list = listByCategory(db, categoryId)
  authorize(db, list, userId, 'add')
  const l = list!
  if (count(db, 'SELECT COUNT(*) n FROM items WHERE list_id = ?', l.id) >= LIMITS.itemsPerList) throw new AppError(409, 'limit')
  const t = now()
  const row = db
    .prepare(
      `INSERT INTO items (list_id, category_id, title, note, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)
       RETURNING id, category_id, title, note, created_by, created_at, updated_at`,
    )
    .get(l.id, categoryId, d.title!, orNull(d.note), userId, t, t) as object
  touch(db, l.id)
  return { ...row, image: null, ...emptyRating(l) }
}

export function itemAccess(db: DB, id: number, userId: number) {
  const list = listByItem(db, id)
  const role = authorize(db, list, userId, 'view')
  const item = db.prepare('SELECT title, note, category_id, created_by, image_message_id FROM items WHERE id = ?').get(id) as Required<ItemIn> & {
    created_by: number
    image_message_id: number | null
  }
  if (!canEditItem(role, userId, item.created_by)) throw new AppError(403, 'forbidden')
  return { list: list!, item }
}

export function updateItem(db: DB, id: number, userId: number, p: ItemIn) {
  const { list, item } = itemAccess(db, id, userId)
  if (p.category_id !== undefined && listByCategory(db, p.category_id)?.id !== list.id) throw new AppError(400, 'bad_category')
  db.prepare('UPDATE items SET title = ?, note = ?, category_id = ?, updated_at = ? WHERE id = ?').run(
    p.title ?? item.title,
    p.note === undefined ? item.note : orNull(p.note),
    p.category_id ?? item.category_id,
    now(),
    id,
  )
  touch(db, list.id)
}

export function deleteItem(db: DB, id: number, userId: number) {
  const { list, item } = itemAccess(db, id, userId)
  db.prepare('DELETE FROM items WHERE id = ?').run(id)
  touch(db, list.id)
  dropImages([item.image_message_id])
}

const imagesWhere = (db: DB, where: string, key: number) =>
  (db.prepare(`SELECT image_message_id FROM items WHERE ${where} AND image_message_id IS NOT NULL`).all(key) as { image_message_id: number }[]).map(
    r => r.image_message_id,
  )
