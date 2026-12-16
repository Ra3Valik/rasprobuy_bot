declare global {
  interface Window {
    Telegram?: { WebApp: any }
  }
}

export const tg = window.Telegram?.WebApp

export class ApiError extends Error {
  status: number
  code: string
  constructor(status: number, code: string, message: string) {
    super(message)
    this.status = status
    this.code = code
  }
}

// Пути относительные: приложение живёт под /rasprobuy/
export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers: Record<string, string> = { authorization: `tma ${tg?.initData ?? ''}` }
  if (typeof init.body === 'string') headers['content-type'] = 'application/json'
  const r = await fetch(`api/${path}`, { ...init, headers: { ...headers, ...(init.headers as object) } })
  const j = await r.json().catch(() => null)
  if (!r.ok) throw new ApiError(r.status, j?.error?.code ?? 'error', j?.error?.message ?? r.statusText)
  return j as T
}

export const send = <T>(method: string, path: string, body?: object) =>
  api<T>(path, { method, body: body && JSON.stringify(body) })

export type Me = { id: number; username: string | null; first_name: string; lang: 'ru' | 'en'; bot: { username: string; app: string } }
export type Visibility = 'public' | 'private'
export type Role = 'owner' | 'member' | 'invited' | 'viewer' | 'none'

export type ListCard = {
  public_id: string
  title: string
  visibility: Visibility
  owner_id: number
  owner_name: string
  items: number
  status?: 'invited' | 'active'
}

export type Rating = {
  my: number | null
  avg: number | null
  count: number
  author?: number | null
  scores?: Record<number, number>
}

export type Item = Rating & {
  id: number
  category_id: number
  title: string
  note: string | null
  image: string | null
  comments: number
  created_by: number
  created_at: number
}

export type Comment = { id: number; user_id: number; first_name: string; text: string; created_at: number }

export type Category = { id: number; title: string; emoji: string | null; position: number }
export type Person = { id: number; first_name: string }

export type ListMeta = {
  public_id: string
  title: string
  description: string | null
  visibility: Visibility
  owner: Person
  hidden: boolean
}

export type CatalogCard = { public_id: string; title: string; description: string | null; owner_name: string; items: number; votes: number }
export type CatalogPage = { lists: CatalogCard[]; next: string | null }

export type Member = Person & { username: string | null; status: 'invited' | 'active' }
export type Friend = Person & { username: string | null }
export type Friends = { friends: Friend[]; incoming: Friend[]; outgoing: Friend[] }

export type ListFull = {
  list: ListMeta
  role: Role
  people?: Person[]
  members?: Member[]
  categories: Category[]
  items: Item[]
}
