import { useEffect, useState } from 'preact/hooks'
import { api, send, type Category, type Item, type ListMeta, type Visibility } from '../api.ts'
import { t } from '../i18n.ts'
import type { ScreenProps } from '../nav.ts'
import { compressImage, confirm, Rate, showError } from '../components/ui.tsx'

// Обёртка: блокирует кнопки на время запроса и показывает ошибку
function useBusy() {
  const [busy, setBusy] = useState(false)
  const run = async (fn: () => Promise<unknown>) => {
    if (busy) return
    setBusy(true)
    try {
      await fn()
    } catch (e) {
      showError(e)
    } finally {
      setBusy(false)
    }
  }
  return [busy, run] as const
}

const Field = ({ label, children }: { label: string; children: any }) => (
  <label class="field">
    <span>{label}</span>
    {children}
  </label>
)

export function ListForm({ nav, list }: ScreenProps & { list?: ListMeta }) {
  const [title, setTitle] = useState(list?.title ?? '')
  const [description, setDescription] = useState(list?.description ?? '')
  const [visibility, setVisibility] = useState<Visibility>(list?.visibility ?? 'private')
  const [busy, run] = useBusy()

  const save = () =>
    run(async () => {
      const body = { title, description, visibility }
      if (!list) {
        const { public_id } = await send<{ public_id: string }>('POST', 'lists', body)
        return nav.replace({ name: 'list', pid: public_id })
      }
      const changed = visibility !== list.visibility
      if (changed && !(await confirm(visibility === 'public' ? t.confirmToPublic : t.confirmToPrivate))) return
      await send('PATCH', `lists/${list.public_id}`, { ...body, confirm: changed })
      nav.back()
    })

  const remove = () =>
    run(async () => {
      if (!(await confirm(t.confirmDeleteList))) return
      await send('DELETE', `lists/${list!.public_id}`)
      nav.back(2)
    })

  return (
    <main>
      <h1>{list ? t.editListTitle : t.newListTitle}</h1>
      <Field label={t.title}>
        <input class="input" maxLength={100} value={title} onInput={e => setTitle(e.currentTarget.value)} />
      </Field>
      <Field label={t.description}>
        <textarea class="input" maxLength={300} rows={3} value={description} onInput={e => setDescription(e.currentTarget.value)} />
      </Field>
      <div class="segmented">
        {(['private', 'public'] as const).map(vis => (
          <button class={visibility === vis ? 'active' : ''} onClick={() => setVisibility(vis)}>
            {vis === 'public' ? `🌐 ${t.public}` : `🔒 ${t.private}`}
          </button>
        ))}
      </div>
      <p class="hint">{visibility === 'public' ? t.publicHint : t.privateHint}</p>
      <button class="btn wide" disabled={busy || !title.trim()} onClick={save}>
        {t.save}
      </button>
      {list && (
        <button class="btn danger wide" disabled={busy} onClick={remove}>
          {t.delete}
        </button>
      )}
    </main>
  )
}

export function CategoryForm({ nav, pid, categories, category }: ScreenProps & { pid: string; categories: Category[]; category?: Category }) {
  const [title, setTitle] = useState(category?.title ?? '')
  const [emoji, setEmoji] = useState(category?.emoji ?? '')
  const [busy, run] = useBusy()
  const idx = category ? categories.findIndex(c => c.id === category.id) : -1

  const save = () =>
    run(async () => {
      if (category) await send('PATCH', `categories/${category.id}`, { title, emoji })
      else await send('POST', `lists/${pid}/categories`, { title, emoji })
      nav.back()
    })

  // перестановка с соседом: обмен позициями
  const move = (dir: -1 | 1) =>
    run(async () => {
      const other = categories[idx + dir]
      await send('PATCH', `categories/${category!.id}`, { position: other.position })
      await send('PATCH', `categories/${other.id}`, { position: category!.position })
      nav.back()
    })

  const remove = () =>
    run(async () => {
      if (!(await confirm(t.confirmDeleteCategory))) return
      await send('DELETE', `categories/${category!.id}`)
      nav.back()
    })

  return (
    <main>
      <h1>{category ? t.editCategoryTitle : t.newCategoryTitle}</h1>
      <div class="row">
        <Field label={t.emoji}>
          <input class="input emoji" maxLength={8} value={emoji} onInput={e => setEmoji(e.currentTarget.value)} />
        </Field>
        <Field label={t.title}>
          <input class="input" maxLength={100} value={title} onInput={e => setTitle(e.currentTarget.value)} />
        </Field>
      </div>
      <button class="btn wide" disabled={busy || !title.trim()} onClick={save}>
        {t.save}
      </button>
      {category && (
        <>
          <div class="row">
            <button class="btn secondary" disabled={busy || idx <= 0} onClick={() => move(-1)}>
              {t.moveUp}
            </button>
            <button class="btn secondary" disabled={busy || idx >= categories.length - 1} onClick={() => move(1)}>
              {t.moveDown}
            </button>
          </div>
          <button class="btn danger wide" disabled={busy} onClick={remove}>
            {t.delete}
          </button>
        </>
      )}
    </main>
  )
}

export function ItemForm({ nav, categories, categoryId, item }: ScreenProps & { categories: Category[]; categoryId: number; item?: Item }) {
  const [title, setTitle] = useState(item?.title ?? '')
  const [note, setNote] = useState(item?.note ?? '')
  const [cat, setCat] = useState(categoryId)
  const [busy, run] = useBusy()
  const [preview, setPreview] = useState(item?.image ?? null)
  const [file, setFile] = useState<Blob | null>(null)
  const [url, setUrl] = useState<string | null>(null) // картинка из поиска
  const [score, setScore] = useState(item?.my ?? null)
  const [searching, setSearching] = useState(false)

  const pick = (input: HTMLInputElement) =>
    run(async () => {
      const f = input.files?.[0]
      input.value = ''
      if (!f) return
      const blob = await compressImage(f)
      setFile(blob)
      setUrl(null)
      setPreview(URL.createObjectURL(blob))
    })

  const save = () =>
    run(async () => {
      let id = item?.id
      if (id) await send('PATCH', `items/${id}`, { title, note, category_id: cat })
      else id = (await send<Item>('POST', `categories/${cat}/items`, { title, note })).id
      // вариант уже сохранён: ошибки оценки и картинки показываем, но с формы уходим, чтобы не создать дубль
      try {
        if (score !== (item?.my ?? null))
          await (score === null ? send('DELETE', `items/${id}/rating`) : send('PUT', `items/${id}/rating`, { score }))
        if (url) await send('POST', `items/${id}/image-url`, { url })
        else if (file) {
          const form = new FormData()
          form.set('image', file, 'photo.jpg')
          await api(`items/${id}/image`, { method: 'POST', body: form })
        } else if (item?.image && !preview) await send('DELETE', `items/${id}/image`)
      } catch (e) {
        showError(e)
      }
      nav.back()
    })

  return (
    <main>
      <h1>{item ? t.editItemTitle : t.newItemTitle}</h1>
      <Field label={t.title}>
        <input class="input" maxLength={100} value={title} onInput={e => setTitle(e.currentTarget.value)} />
      </Field>
      <Field label={t.category}>
        <select class="input" value={cat} onChange={e => setCat(Number(e.currentTarget.value))}>
          {categories.map(c => (
            <option value={c.id}>
              {c.emoji} {c.title}
            </option>
          ))}
        </select>
      </Field>
      <Field label={t.note}>
        <textarea class="input" maxLength={500} rows={4} value={note} onInput={e => setNote(e.currentTarget.value)} />
      </Field>
      {preview ? (
        <div class="photo-edit">
          <img class="photo" src={preview} alt="" />
          <button
            class="btn small danger"
            onClick={() => {
              setPreview(null)
              setFile(null)
              setUrl(null)
            }}
          >
            {t.removePhoto}
          </button>
        </div>
      ) : searching ? (
        <PicSearch
          initial={title}
          onPick={(thumb, full) => {
            setPreview(thumb)
            setUrl(full)
            setFile(null)
            setSearching(false)
          }}
        />
      ) : (
        <div class="row">
          <label class="btn secondary">
            {t.addPhoto}
            <input type="file" accept="image/*" hidden onChange={e => pick(e.currentTarget)} />
          </label>
          <button class="btn secondary" onClick={() => setSearching(true)}>
            {t.findPhoto}
          </button>
        </div>
      )}
      {/* не <label>: клик по подписи нажал бы первую кнопку */}
      <div class="field">
        <span>{t.yourScore}</span>
        <Rate value={score} onPick={setScore} />
      </div>
      <button class="btn wide" disabled={busy || !title.trim()} onClick={save}>
        {t.save}
      </button>
    </main>
  )
}

type Pic = { thumb: string; full: string }

// Поиск идёт из браузера прямо в Wikimedia Commons: наш сервер не тратит ни запросов, ни трафика.
// Выбранную картинку Telegram потом сам скачает по ссылке (POST items/:id/image-url).
async function searchPics(q: string): Promise<Pic[]> {
  const p = new URLSearchParams({
    action: 'query', format: 'json', origin: '*', generator: 'search', gsrnamespace: '6',
    gsrsearch: `${q} filetype:bitmap`, gsrlimit: '18', prop: 'imageinfo', iiprop: 'url|mime', iiurlwidth: '330',
  })
  const j = await (await fetch(`https://commons.wikimedia.org/w/api.php?${p}`)).json()
  return (Object.values(j.query?.pages ?? {}) as any[])
    .sort((a, b) => a.index - b.index)
    .map(page => page.imageinfo?.[0])
    .filter(i => i?.thumburl && /jpeg|png|webp/.test(i.mime))
    .map(i => ({ thumb: i.thumburl, full: i.responsiveUrls?.['2'] ?? i.thumburl }))
}

function PicSearch({ initial, onPick }: { initial: string; onPick: (thumb: string, full: string) => void }) {
  const [q, setQ] = useState(initial)
  const [pics, setPics] = useState<Pic[] | null>(null)
  useEffect(() => {
    if (!q.trim()) return setPics([])
    let live = true
    const h = setTimeout(() => searchPics(q.trim()).then(r => live && setPics(r), showError), 400)
    return () => {
      live = false
      clearTimeout(h)
    }
  }, [q])
  return (
    <div>
      <input class="input" type="search" placeholder={t.photoSearch} value={q} onInput={e => setQ(e.currentTarget.value)} />
      <small class="hint">{t.photoSource}</small>
      {pics?.length === 0 && <p class="hint">{t.nothingFound}</p>}
      <div class="pics">
        {pics?.map(p => (
          <button onClick={() => onPick(p.thumb, p.full)}>
            <img src={p.thumb} alt="" loading="lazy" />
          </button>
        ))}
      </div>
    </div>
  )
}
