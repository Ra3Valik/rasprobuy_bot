import { useEffect, useLayoutEffect, useState } from 'preact/hooks'
import { api, send, type ApiError, type Comment, type Item, type ListFull, type Rating } from '../api.ts'
import { t } from '../i18n.ts'
import type { ScreenProps } from '../nav.ts'
import { alert, choose, confirm, Empty, overlay, Rate, Score, shareLink, showError, Skeleton } from '../components/ui.tsx'

type Filter = 'all' | 'fav' | 'bad' | 'unrated'
type Sort = 'own' | 'mine' | 'avg' | 'new'

const FILTERS: Record<Filter, (my: number | null) => boolean> = {
  all: () => true,
  fav: m => m !== null && m >= 8,
  bad: m => m !== null && m <= 4,
  unrated: m => m === null,
}
const filterLabel = (f: Filter) => ({ all: t.filterAll, fav: t.filterFav, bad: t.filterBad, unrated: t.filterUnrated })[f]

// ponytail: у вариантов нет поля position, «свой порядок» = порядок добавления
const SORTS: Record<Sort, (a: Item, b: Item) => number> = {
  own: (a, b) => a.id - b.id,
  mine: (a, b) => (b.my ?? 0) - (a.my ?? 0),
  avg: (a, b) => (b.avg ?? 0) - (a.avg ?? 0),
  new: (a, b) => b.id - a.id,
}
const sortLabel = (s: Sort) => ({ own: t.sortOwn, mine: t.sortMine, avg: t.sortAvg, new: t.sortNew })[s]

export function ListScreen({ nav, v, pid, me }: ScreenProps & { pid: string }) {
  const [data, setData] = useState<ListFull | null>(null)
  const [error, setError] = useState<ApiError | null>(null)
  const [q, setQ] = useState('')
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<Filter>('all')
  const [sort, setSort] = useState<Sort>('own')
  const [collapsed, setCollapsed] = useState<Set<number>>(new Set())
  const [openId, setOpenId] = useState<number | null>(null)

  useEffect(() => {
    api<ListFull>(`lists/${pid}`).then(setData, setError)
  }, [v])

  useEffect(() => {
    const h = setTimeout(() => setQuery(q.trim().toLowerCase()), 300)
    return () => clearTimeout(h)
  }, [q])

  if (error) return <Empty>{error.status === 403 ? t.noAccess : error.status === 404 ? t.notFound : error.message}</Empty>
  if (!data) return <Skeleton />

  const { list, role, categories, items } = data
  const canAdd = role === 'owner' || role === 'member'
  const canEdit = (i: Item) => role === 'owner' || (role === 'member' && i.created_by === me.id)
  const patchItem = (id: number, p: Partial<Item>) =>
    setData(d => d && { ...d, items: d.items.map(i => (i.id === id ? { ...i, ...p } : i)) })

  async function rate(item: Item, next: number | null) {
    patchItem(item.id, { my: next })
    try {
      const path = `items/${item.id}/rating`
      patchItem(item.id, await (next === null ? send<Rating>('DELETE', path) : send<Rating>('PUT', path, { score: next })))
    } catch (e) {
      patchItem(item.id, { my: item.my })
      showError(e)
    }
  }

  async function remove(item: Item) {
    if (!(await confirm(t.confirmDeleteItem))) return
    try {
      await send('DELETE', `items/${item.id}`)
      setOpenId(null)
      setData(d => d && { ...d, items: d.items.filter(i => i.id !== item.id) })
    } catch (e) {
      showError(e)
    }
  }

  async function reportList() {
    const reason = await choose(t.reportQuestion, [
      { id: t.reportSpam, text: t.reportSpam },
      { id: t.reportBad, text: t.reportBad, destructive: true },
    ])
    if (!reason) return
    try {
      await send('POST', `lists/${pid}/report`, { reason })
      alert(t.reportThanks)
    } catch (e) {
      showError(e)
    }
  }

  const filtering = query !== '' || filter !== 'all'
  const shown = items
    .filter(i => FILTERS[filter](i.my) && (!query || `${i.title}\n${i.note ?? ''}`.toLowerCase().includes(query)))
    .sort(SORTS[sort])
  const open = items.find(i => i.id === openId)
  const toggle = (id: number) =>
    setCollapsed(s => {
      const n = new Set(s)
      n.has(id) ? n.delete(id) : n.add(id)
      return n
    })

  return (
    <main>
      <header class="list-head">
        <div class="row">
          <h1>
            {list.visibility === 'public' ? '🌐' : '🔒'} {list.title}
          </h1>
          {role === 'owner' && (
            <button class="btn small secondary" onClick={() => nav.push({ name: 'listForm', list })}>
              {t.edit}
            </button>
          )}
        </div>
        <small class="hint">
          {t.by} {list.owner.first_name} · {list.visibility === 'public' ? t.public : t.private}
        </small>
        {list.description && <p class="pre">{list.description}</p>}
        {list.hidden && <p class="banner">{t.hiddenByModerator}</p>}
        <div class="row head-actions">
          <button
            class="btn small secondary"
            onClick={() => shareLink(`https://t.me/${me.bot.username}/${me.bot.app}?startapp=l_${pid}`, list.title)}
          >
            {t.share}
          </button>
          {list.visibility === 'public' && role !== 'owner' && (
            <button class="btn small danger" onClick={reportList}>
              {t.report}
            </button>
          )}
          {list.visibility === 'private' && (
            <button class="btn small secondary" onClick={() => nav.push({ name: 'members', pid })}>
              {t.members} · {(data.members?.filter(m => m.status === 'active').length ?? 0) + 1}
            </button>
          )}
        </div>
      </header>

      {items.length > 0 && (
        <div class="toolbar">
          <input class="input" type="search" placeholder={t.search} value={q} onInput={e => setQ(e.currentTarget.value)} />
          <div class="chips">
            {(Object.keys(FILTERS) as Filter[]).map(f => (
              <button class={`chip ${filter === f ? 'active' : ''}`} onClick={() => setFilter(f)}>
                {filterLabel(f)}
              </button>
            ))}
          </div>
          <select class="input" value={sort} onChange={e => setSort(e.currentTarget.value as Sort)}>
            {(Object.keys(SORTS) as Sort[]).map(s => (
              <option value={s}>{sortLabel(s)}</option>
            ))}
          </select>
        </div>
      )}

      {categories.length === 0 && <Empty>{canAdd ? t.noCategories : t.noItems}</Empty>}
      {filtering && shown.length === 0 && <Empty>{t.nothingFound}</Empty>}

      {categories.map(c => {
        const its = shown.filter(i => i.category_id === c.id)
        if (filtering && !its.length) return null
        const isOpen = !collapsed.has(c.id)
        return (
          <section class="cat">
            <div class="row">
              <button class="cat-title" onClick={() => toggle(c.id)}>
                {isOpen ? '▾' : '▸'} {c.emoji} {c.title} <small class="hint">{its.length}</small>
              </button>
              {role === 'owner' && (
                <button class="icon" onClick={() => nav.push({ name: 'categoryForm', pid, categories, category: c })}>
                  ✎
                </button>
              )}
            </div>
            {isOpen && (
              <>
                {its.map(i => (
                  <button class="item" onClick={() => setOpenId(i.id)}>
                    {i.image && <img class="thumb" src={i.image} alt="" loading="lazy" />}
                    <span class="item-title">{i.title}</span>
                    {i.comments > 0 && <small class="hint">💬 {i.comments}</small>}
                    {i.count > 0 && <small class="hint">⌀ {i.avg!.toFixed(1)}</small>}
                    <Score value={i.my} />
                  </button>
                ))}
                {canAdd && (
                  <button class="link" onClick={() => nav.push({ name: 'itemForm', categories, categoryId: c.id })}>
                    {t.addItem}
                  </button>
                )}
              </>
            )}
          </section>
        )
      })}

      {canAdd && (
        <button class="btn secondary wide" onClick={() => nav.push({ name: 'categoryForm', pid, categories })}>
          {t.addCategory}
        </button>
      )}

      {open && (
        <ItemSheet
          item={open}
          data={data}
          me={me.id}
          canEdit={canEdit(open)}
          onRate={n => rate(open, n)}
          onComments={n => patchItem(open.id, { comments: n })}
          onClose={() => setOpenId(null)}
          onEdit={() => {
            setOpenId(null)
            nav.push({ name: 'itemForm', categories, categoryId: open.category_id, item: open })
          }}
          onDelete={() => remove(open)}
        />
      )}
    </main>
  )
}

const Row = ({ label, children }: { label: string; children: any }) => (
  <div class="kv">
    <span>{label}</span>
    {children}
  </div>
)

function ItemSheet(p: {
  item: Item
  data: ListFull
  me: number
  canEdit: boolean
  onRate: (n: number | null) => void
  onComments: (n: number) => void
  onClose: () => void
  onEdit: () => void
  onDelete: () => void
}) {
  const { item, data } = p
  // layout: обработчик должен стоять сразу, а не через кадр
  useLayoutEffect(() => {
    overlay.close = p.onClose
    return () => void (overlay.close = null)
  })
  return (
    <div class="backdrop" onClick={p.onClose}>
      <div class="sheet" onClick={e => e.stopPropagation()}>
        {item.image && <img class="photo" src={item.image} alt="" />}
        <h2>{item.title}</h2>
        {item.note && <p class="note">{item.note}</p>}
        <Rate value={item.my} onPick={p.onRate} />
        {data.list.visibility === 'public' ? (
          <>
            <Row label={`${t.author} (${data.list.owner.first_name})`}>
              <Score value={item.author} />
            </Row>
            <Row label={`${t.others} (${item.count})`}>
              <Score value={item.avg} avg />
            </Row>
            <Row label={t.yours}>
              <Score value={item.my} />
            </Row>
          </>
        ) : (
          <>
            {data.people!.map(person => (
              <Row label={person.first_name}>
                <Score value={item.scores?.[person.id]} />
              </Row>
            ))}
            <Row label={t.average}>
              <Score value={item.avg} avg />
            </Row>
          </>
        )}
        <Comments itemId={item.id} me={p.me} isOwner={data.role === 'owner'} onCount={p.onComments} />
        {p.canEdit && (
          <div class="row actions">
            <button class="btn secondary" onClick={p.onEdit}>
              {t.edit}
            </button>
            <button class="btn danger" onClick={p.onDelete}>
              {t.delete}
            </button>
          </div>
        )}
      </div>
    </div>
  )
}

function Comments({ itemId, me, isOwner, onCount }: { itemId: number; me: number; isOwner: boolean; onCount: (n: number) => void }) {
  const [list, setList] = useState<Comment[] | null>(null)
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const load = (cs: Comment[]) => {
    setList(cs)
    onCount(cs.length)
  }
  useEffect(() => void api<Comment[]>(`items/${itemId}/comments`).then(load, showError), [itemId])

  if (!list) return null

  async function post() {
    setBusy(true)
    try {
      load(await send<Comment[]>('POST', `items/${itemId}/comments`, { text }))
      setText('')
    } catch (e) {
      showError(e)
    }
    setBusy(false)
  }
  async function remove(id: number) {
    if (!(await confirm(t.confirmDeleteComment))) return
    try {
      load(await send<Comment[]>('DELETE', `comments/${id}`))
    } catch (e) {
      showError(e)
    }
  }

  return (
    <div class="comments">
      <h3>
        {t.comments} {list.length > 0 && <small class="hint">{list.length}</small>}
      </h3>
      {list.length === 0 && <p class="hint">{t.noComments}</p>}
      {list.map(c => (
        <div class="comment">
          <div class="row">
            <b>{c.first_name}</b>
            <small class="hint">{new Date(c.created_at * 1000).toLocaleDateString()}</small>
            {(c.user_id === me || isOwner) && (
              <button class="icon" onClick={() => remove(c.id)}>
                ✕
              </button>
            )}
          </div>
          <p class="pre">{c.text}</p>
        </div>
      ))}
      <textarea class="input" maxLength={500} rows={2} placeholder={t.commentPlaceholder} value={text} onInput={e => setText(e.currentTarget.value)} />
      <button class="btn wide" disabled={busy || !text.trim()} onClick={post}>
        {t.sendComment}
      </button>
    </div>
  )
}
