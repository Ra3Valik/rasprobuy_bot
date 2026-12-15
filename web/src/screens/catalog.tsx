import { useEffect, useRef, useState } from 'preact/hooks'
import { api, type CatalogPage, type CatalogCard } from '../api.ts'
import { itemsCount, plural, t } from '../i18n.ts'
import type { ScreenProps } from '../nav.ts'
import { Empty, showError, Skeleton } from '../components/ui.tsx'

type Sort = 'new' | 'popular'

export function CatalogScreen({ nav, v }: ScreenProps) {
  const [q, setQ] = useState('')
  const [query, setQuery] = useState('')
  const [sort, setSort] = useState<Sort>('new')
  const [lists, setLists] = useState<CatalogCard[] | null>(null)
  const [next, setNext] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const seq = useRef(0) // ответ на устаревший запрос (поиск уже поменялся) отбрасываем

  const load = async (cursor?: string) => {
    const my = cursor ? seq.current : ++seq.current
    setLoading(true)
    try {
      const p = new URLSearchParams({ q: query, sort })
      if (cursor) p.set('cursor', cursor)
      const page = await api<CatalogPage>(`catalog?${p}`)
      if (my !== seq.current) return
      setLists(prev => (cursor && prev ? [...prev, ...page.lists] : page.lists))
      setNext(page.next)
    } catch (e) {
      showError(e)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    const h = setTimeout(() => setQuery(q.trim()), 300)
    return () => clearTimeout(h)
  }, [q])
  useEffect(() => void load(), [query, sort, v])

  return (
    <main class="with-tabs">
      <h1>{t.catalogTitle}</h1>
      <div class="toolbar catalog-toolbar">
        <input class="input" type="search" placeholder={t.catalogSearch} value={q} onInput={e => setQ(e.currentTarget.value)} />
        <div class="segmented">
          {(['new', 'popular'] as const).map(s => (
            <button class={sort === s ? 'active' : ''} onClick={() => setSort(s)}>
              {s === 'new' ? t.sortNew : t.sortPopular}
            </button>
          ))}
        </div>
      </div>

      {!lists ? (
        <Skeleton />
      ) : lists.length === 0 ? (
        <Empty>{query ? t.nothingFound : t.catalogEmpty}</Empty>
      ) : (
        lists.map(l => (
          <button class="card" onClick={() => nav.push({ name: 'list', pid: l.public_id })}>
            <span class="card-icon">🌐</span>
            <span class="card-body">
              <b>{l.title}</b>
              <small>
                {l.owner_name} · {itemsCount(l.items)} · {plural(l.votes, ['голос', 'голоса', 'голосов'])}
              </small>
            </span>
          </button>
        ))
      )}
      {next && (
        <button class="btn secondary wide" disabled={loading} onClick={() => load(next)}>
          {t.showMore}
        </button>
      )}
    </main>
  )
}
