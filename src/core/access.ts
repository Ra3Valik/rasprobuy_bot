import type { DB } from '../db.ts'
import { AppError } from './errors.ts'

export type ListRow = {
  id: number
  public_id: string
  owner_id: number
  title: string
  description: string | null
  visibility: 'public' | 'private'
  is_hidden: number
  created_at: number
  updated_at: number
}

// viewer — любой пользователь в открытом списке (в том числе бывший участник), invited — ещё не принял приглашение
export type Role = 'owner' | 'member' | 'invited' | 'viewer' | 'none'
export type Action = 'view' | 'rate' | 'add' | 'editCategory' | 'manage' | 'leave'

const RULES: Record<Action, Role[]> = {
  view: ['owner', 'member', 'viewer'],
  rate: ['owner', 'member', 'viewer'],
  add: ['owner', 'member'],
  editCategory: ['owner'],
  manage: ['owner'],
  leave: ['member'],
}

export function roleOf(db: DB, list: ListRow, userId: number): Role {
  if (list.owner_id === userId) return 'owner'
  if (list.visibility === 'public') return 'viewer'
  const m = db.prepare('SELECT status FROM list_members WHERE list_id = ? AND user_id = ?').get(list.id, userId) as
    | { status: 'invited' | 'active' }
    | undefined
  return m?.status === 'active' ? 'member' : m ? 'invited' : 'none'
}

export const can = (role: Role, action: Action) => RULES[action].includes(role)

// участник закрытого списка правит только свои варианты, владелец — любые
export const canEditItem = (role: Role, userId: number, createdBy: number) =>
  role === 'owner' || (role === 'member' && createdBy === userId)

export function authorize(db: DB, list: ListRow | undefined, userId: number, action: Action): Role {
  if (!list) throw new AppError(404, 'not_found')
  const role = roleOf(db, list, userId)
  if (list.is_hidden && role !== 'owner') throw new AppError(404, 'not_found')
  if (!can(role, action)) throw new AppError(403, 'forbidden')
  return role
}

export const listByPid = (db: DB, pid: string) =>
  db.prepare('SELECT * FROM lists WHERE public_id = ?').get(pid) as ListRow | undefined

export const listByCategory = (db: DB, id: number) =>
  db.prepare('SELECT l.* FROM lists l JOIN categories c ON c.list_id = l.id WHERE c.id = ?').get(id) as ListRow | undefined

export const listByItem = (db: DB, id: number) =>
  db.prepare('SELECT l.* FROM lists l JOIN items i ON i.list_id = l.id WHERE i.id = ?').get(id) as ListRow | undefined
