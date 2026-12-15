/// <reference types="vite/client" />
import { render } from 'preact'
import { useEffect, useState } from 'preact/hooks'
import { api, tg, type Me } from './api.ts'
import { t } from './i18n.ts'
import type { Nav, Screen } from './nav.ts'
import { Empty, Skeleton } from './components/ui.tsx'
import { ListsScreen } from './screens/lists.tsx'
import { ListScreen } from './screens/list.tsx'
import { CategoryForm, ItemForm, ListForm } from './screens/forms.tsx'
import './theme.css'

tg?.ready()
tg?.expand()

// Светлая или тёмная запасная палитра (theme.css). Сами цвета Telegram подставляет в CSS-переменные.
function applyTheme() {
  const dark = tg?.colorScheme ? tg.colorScheme === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches
  document.documentElement.dataset.theme = dark ? 'dark' : 'light'
}
applyTheme()
tg?.onEvent?.('themeChanged', applyTheme)

type Entry = { s: Screen; v: number; key: number }
let keySeq = 0
const entry = (s: Screen): Entry => ({ s, v: 0, key: keySeq++ })

function initialStack(): Entry[] {
  const start: string | undefined = tg?.initDataUnsafe?.start_param
  const stack = [entry({ name: 'home' })]
  if (start?.startsWith('l_')) stack.push(entry({ name: 'list', pid: start.slice(2) }))
  return stack
}

function App() {
  const [me, setMe] = useState<Me | null>(null)
  const [error, setError] = useState('')
  const [stack, setStack] = useState(initialStack)
  const [tab, setTab] = useState<'lists' | 'catalog' | 'friends'>('lists')

  const nav: Nav = {
    push: s => setStack(st => [...st, entry(s)]),
    replace: s => setStack(st => [...st.slice(0, -1), entry(s)]),
    back: (n = 1) =>
      setStack(st => {
        const next = st.slice(0, Math.max(1, st.length - n))
        const top = next[next.length - 1]
        return [...next.slice(0, -1), { ...top, v: top.v + 1 }]
      }),
  }

  useEffect(() => {
    if (tg?.initData) api<Me>('me').then(setMe, e => setError(e.message))
  }, [])

  useEffect(() => {
    const bb = tg?.BackButton
    if (!bb) return
    const onBack = () => nav.back()
    if (stack.length > 1) bb.show()
    else bb.hide()
    bb.onClick(onBack)
    return () => bb.offClick(onBack)
  }, [stack.length])

  if (!tg?.initData) return <Empty>{t.openInTelegram}</Empty>
  if (error) return <Empty>{error}</Empty>
  if (!me) return <Skeleton />

  const view = ({ s, v }: Entry) => {
    const p = { nav, v }
    switch (s.name) {
      case 'home':
        return (
          <>
            {tab === 'lists' ? <ListsScreen {...p} /> : <Empty>{t.soon}</Empty>}
            <nav class="tabs">
              {(['lists', 'catalog', 'friends'] as const).map(k => (
                <button class={tab === k ? 'active' : ''} onClick={() => setTab(k)}>
                  {{ lists: t.tabLists, catalog: t.tabCatalog, friends: t.tabFriends }[k]}
                </button>
              ))}
            </nav>
          </>
        )
      case 'list':
        return <ListScreen {...p} pid={s.pid} me={me} />
      case 'listForm':
        return <ListForm {...p} list={s.list} />
      case 'categoryForm':
        return <CategoryForm {...p} {...s} />
      case 'itemForm':
        return <ItemForm {...p} {...s} />
    }
  }

  // Нижние экраны остаются смонтированными: сохраняются прокрутка и состояние
  return (
    <>
      {stack.map((e, i) => (
        <div key={e.key} hidden={i !== stack.length - 1}>
          {view(e)}
        </div>
      ))}
    </>
  )
}

render(<App />, document.getElementById('app')!)
