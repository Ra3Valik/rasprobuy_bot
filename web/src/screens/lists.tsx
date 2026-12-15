import { useEffect, useState } from 'preact/hooks'
import { api, type ListCard } from '../api.ts'
import { itemsCount, t } from '../i18n.ts'
import type { ScreenProps } from '../nav.ts'
import { Empty, Skeleton } from '../components/ui.tsx'

export function ListCardView({ l, onClick }: { l: ListCard; onClick: () => void }) {
  return (
    <button class="card" onClick={onClick}>
      <span class="card-icon">{l.visibility === 'public' ? '🌐' : '🔒'}</span>
      <span class="card-body">
        <b>{l.title}</b>
        <small>
          {itemsCount(l.items)}
          {l.status ? ` · ${l.owner_name}` : ''}
        </small>
      </span>
    </button>
  )
}

export function ListsScreen({ nav, v }: ScreenProps) {
  const [data, setData] = useState<{ mine: ListCard[]; shared: ListCard[] } | null>(null)
  const [error, setError] = useState('')

  useEffect(() => {
    Promise.all([api<ListCard[]>('lists?scope=mine'), api<ListCard[]>('lists?scope=shared')]).then(
      ([mine, shared]) => setData({ mine, shared }),
      e => setError(e.message),
    )
  }, [v])

  if (error) return <Empty>{error}</Empty>
  if (!data) return <Skeleton />
  const open = (l: ListCard) => nav.push({ name: 'list', pid: l.public_id })
  // ponytail: приглашения (status = invited) покажем с кнопками принять/отклонить на этапе 4
  const shared = data.shared.filter(l => l.status === 'active')

  return (
    <main class="with-tabs">
      <div class="row">
        <h1>{t.mine}</h1>
        <button class="btn small" onClick={() => nav.push({ name: 'listForm' })}>
          {t.newList}
        </button>
      </div>
      {data.mine.length ? data.mine.map(l => <ListCardView l={l} onClick={() => open(l)} />) : <Empty>{t.noLists}</Empty>}
      {shared.length > 0 && (
        <>
          <h2>{t.shared}</h2>
          {shared.map(l => (
            <ListCardView l={l} onClick={() => open(l)} />
          ))}
        </>
      )}
    </main>
  )
}
