/// <reference types="vite/client" />
import { render } from 'preact'
import { useEffect, useState } from 'preact/hooks'
import { api, tg, type Me } from './api.ts'
import { setLang, t } from './i18n.ts'
import type { Nav, Screen } from './nav.ts'
import { Empty, overlay, Skeleton } from './components/ui.tsx'
import { ListsScreen } from './screens/lists.tsx'
import { ListScreen } from './screens/list.tsx'
import { CategoryForm, ItemForm, ListForm } from './screens/forms.tsx'
import { FriendsScreen, MembersScreen } from './screens/friends.tsx'
import { CatalogScreen } from './screens/catalog.tsx'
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

// До ответа /api/me — язык Telegram, как на сервере: ru для ru/uk/be/kk, иначе en
const code: string = tg?.initDataUnsafe?.user?.language_code ?? navigator.language.slice(0, 2)
setLang(!code || ['ru', 'uk', 'be', 'kk'].includes(code) ? 'ru' : 'en')

type Entry = { s: Screen; v: number; key: number }
let keySeq = 0
const entry = (s: Screen): Entry => ({ s, v: 0, key: keySeq++ })

// Куда открыть приложение: диплинк startapp=l_<pid> или ?list=<pid> / ?tab=friends из кнопок бота
const query = new URLSearchParams(location.search)

function initialStack(): Entry[] {
  const start: string | undefined = tg?.initDataUnsafe?.start_param
  const pid = start?.startsWith('l_') ? start.slice(2) : query.get('list')
  const stack = [entry({ name: 'home' })]
  if (pid) stack.push(entry({ name: 'list', pid }))
  return stack
}

type Tab = 'lists' | 'catalog' | 'friends'

function App() {
  const [me, setMe] = useState<Me | null>(null)
  const [error, setError] = useState('')
  const [stack, setStack] = useState(initialStack)
  const [tab, setTab] = useState<Tab>(query.get('tab') === 'friends' ? 'friends' : 'lists')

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
    if (tg?.initData)
      api<Me>('me').then(m => {
        setLang(m.lang)
        setMe(m)
      }, e => setError(e.message))
  }, [])

  useEffect(() => {
    const bb = tg?.BackButton
    if (!bb) return
    const onBack = () => (overlay.close ? overlay.close() : nav.back())
    if (stack.length > 1) bb.show()
    else bb.hide()
    bb.onClick(onBack)
    return () => bb.offClick(onBack)
  }, [stack.length])

  if (!tg?.initData) return <Empty>{t.openInTelegram}</Empty>
  if (error) return <Empty>{error}</Empty>
  if (!me) return <Skeleton />

  const view = ({ s, v }: Entry) => {
    const p = { nav, v, me }
    switch (s.name) {
      case 'home':
        return (
          <>
            {tab === 'lists' ? <ListsScreen {...p} /> : tab === 'friends' ? <FriendsScreen {...p} /> : <CatalogScreen {...p} />}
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
        return <ListScreen {...p} pid={s.pid} />
      case 'listForm':
        return <ListForm {...p} list={s.list} />
      case 'categoryForm':
        return <CategoryForm {...p} {...s} />
      case 'itemForm':
        return <ItemForm {...p} {...s} />
      case 'members':
        return <MembersScreen {...p} pid={s.pid} />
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
