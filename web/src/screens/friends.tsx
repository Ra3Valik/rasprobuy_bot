import { useEffect, useState } from 'preact/hooks'
import { api, send, tg, type Friend, type Friends, type ListFull } from '../api.ts'
import { t } from '../i18n.ts'
import type { ScreenProps } from '../nav.ts'
import { confirm, Empty, shareLink, showError, Skeleton } from '../components/ui.tsx'

const who = (f: Friend) => (f.username ? `${f.first_name} · @${f.username}` : f.first_name)

// Выполнить запрос и перезагрузить экран; ошибку показать
const act = (reload: () => void) => async (fn: () => Promise<unknown>) => {
  try {
    await fn()
    reload()
  } catch (e) {
    showError(e)
  }
}

const setLanguage = (lang: 'ru' | 'en') =>
  send('PATCH', 'me', { lang }).then(() => location.reload(), showError)

async function deleteMe() {
  if (!(await confirm(t.confirmDeleteMe))) return
  try {
    await send('DELETE', 'me')
    tg?.close()
  } catch (e) {
    showError(e)
  }
}

export function FriendsScreen({ v, me }: ScreenProps) {
  const [data, setData] = useState<Friends | null>(null)
  const [error, setError] = useState('')
  const load = () => api<Friends>('friends').then(setData, e => setError(e.message))
  useEffect(() => void load(), [v])
  const run = act(load)

  const invite = () =>
    run(async () => {
      const { link } = await send<{ link: string }>('POST', 'friends/invite')
      shareLink(link, t.inviteText)
    })

  if (error) return <Empty>{error}</Empty>
  if (!data) return <Skeleton />

  return (
    <main class="with-tabs">
      <div class="row">
        <h1>{t.friends}</h1>
        <button class="btn small" onClick={invite}>
          {t.inviteFriend}
        </button>
      </div>

      {data.incoming.length > 0 && <h2>{t.incoming}</h2>}
      {data.incoming.map(f => (
        <div class="person">
          <span class="person-name">{who(f)}</span>
          <button class="btn small" onClick={() => run(() => send('POST', `friends/${f.id}/accept`))}>
            {t.accept}
          </button>
          <button class="btn small secondary" onClick={() => run(() => send('DELETE', `friends/${f.id}`))}>
            {t.decline}
          </button>
        </div>
      ))}

      {data.friends.length === 0 && data.incoming.length === 0 && <Empty>{t.noFriends}</Empty>}
      {data.friends.map(f => (
        <div class="person">
          <span class="person-name">{who(f)}</span>
          <button
            class="icon"
            aria-label={t.remove}
            onClick={() => run(async () => (await confirm(t.confirmUnfriend)) && send('DELETE', `friends/${f.id}`))}
          >
            ✕
          </button>
        </div>
      ))}

      {data.outgoing.length > 0 && <h2>{t.outgoing}</h2>}
      {data.outgoing.map(f => (
        <div class="person">
          <span class="person-name hint">{who(f)}</span>
          <button class="btn small secondary" onClick={() => run(() => send('DELETE', `friends/${f.id}`))}>
            {t.cancel}
          </button>
        </div>
      ))}

      <h2>{t.settings}</h2>
      <div class="person">
        <span class="person-name">{t.language}</span>
        <div class="segmented">
          {(['ru', 'en'] as const).map(l => (
            <button class={me.lang === l ? 'active' : ''} onClick={() => setLanguage(l)}>
              {l === 'ru' ? 'Русский' : 'English'}
            </button>
          ))}
        </div>
      </div>
      <button class="btn danger wide" onClick={deleteMe}>
        {t.deleteMe}
      </button>
    </main>
  )
}

export function MembersScreen({ nav, v, me, pid }: ScreenProps & { pid: string }) {
  const [list, setList] = useState<ListFull | null>(null)
  const [friends, setFriends] = useState<Friend[]>([])
  const [error, setError] = useState('')

  const load = () =>
    api<ListFull>(`lists/${pid}`).then(l => {
      setList(l)
      if (l.role === 'owner') api<Friends>('friends').then(f => setFriends(f.friends), showError)
    }, e => setError(e.message))
  useEffect(() => void load(), [v])
  const run = act(load)

  if (error) return <Empty>{error}</Empty>
  if (!list) return <Skeleton />

  const isOwner = list.role === 'owner'
  const members = list.members ?? []
  const candidates = friends.filter(f => !members.some(m => m.id === f.id))

  const leave = async () => {
    if (!(await confirm(t.confirmLeave))) return
    try {
      await send('DELETE', `lists/${pid}/members/${me.id}`)
      nav.back(99) // на главный экран: доступа к списку больше нет
    } catch (e) {
      showError(e)
    }
  }

  return (
    <main>
      <h1>{t.members}</h1>
      <p class="hint">{list.list.title}</p>

      <div class="person">
        <span class="person-name">{list.list.owner.first_name}</span>
        <small class="hint">{t.owner}</small>
      </div>
      {members.map(m => (
        <div class="person">
          <span class="person-name">{who(m)}</span>
          <small class="hint">{m.status === 'active' ? t.memberActive : t.memberInvited}</small>
          {isOwner && (
            <button
              class="icon"
              aria-label={t.remove}
              onClick={() => run(async () => (await confirm(t.confirmKick)) && send('DELETE', `lists/${pid}/members/${m.id}`))}
            >
              ✕
            </button>
          )}
        </div>
      ))}

      {isOwner && (
        <>
          <h2>{t.addFromFriends}</h2>
          {friends.length === 0 ? (
            <Empty>{t.noFriendsYet}</Empty>
          ) : candidates.length === 0 ? (
            <Empty>{t.noFriendsToInvite}</Empty>
          ) : (
            candidates.map(f => (
              <button class="person" onClick={() => run(() => send('POST', `lists/${pid}/members`, { userId: f.id }))}>
                <span class="person-name">{who(f)}</span>
                <span class="link">＋</span>
              </button>
            ))
          )}
        </>
      )}

      {list.role === 'member' && (
        <button class="btn danger wide" onClick={leave}>
          {t.leaveList}
        </button>
      )}
    </main>
  )
}
