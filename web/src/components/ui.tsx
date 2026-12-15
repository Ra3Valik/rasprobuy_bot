import { ApiError, tg } from '../api.ts'
import { t } from '../i18n.ts'

export const confirm = (message: string) =>
  new Promise<boolean>(resolve => (tg?.showConfirm ? tg.showConfirm(message, resolve) : resolve(window.confirm(message))))

export const alert = (message: string) => (tg?.showAlert ? tg.showAlert(message) : window.alert(message))

// Системный попап Telegram с вариантами (до двух) и «Отмена»; null — отмена
export const choose = (message: string, options: { id: string; text: string; destructive?: boolean }[]) =>
  new Promise<string | null>(resolve => {
    if (!tg?.showPopup) return resolve(window.confirm(message) ? options[0].id : null)
    tg.showPopup(
      { message, buttons: [...options.map(o => ({ id: o.id, type: o.destructive ? 'destructive' : 'default', text: o.text })), { type: 'cancel' }] },
      (id: string) => resolve(id || null),
    )
  })

export const showError = (e: unknown) =>
  alert(e instanceof ApiError ? (t.errors[e.code] ?? e.message) : e instanceof Error ? e.message : t.error)

// Открытая поверх экрана панель: системная «Назад» сначала закрывает её (main.tsx)
export const overlay: { close: (() => void) | null } = { close: null }

// Системное окно выбора чата Telegram
export function shareLink(url: string, text: string) {
  const share = `https://t.me/share/url?url=${encodeURIComponent(url)}&text=${encodeURIComponent(text)}`
  if (tg?.openTelegramLink) tg.openTelegramLink(share)
  else window.open(share, '_blank')
}

export const haptic =() => tg?.HapticFeedback?.selectionChanged()

export const scoreClass = (s: number) => (s >= 8 ? 'good' : s >= 5 ? 'mid' : 'bad')

export const fmtAvg = (x: number | null) => (x === null ? '—' : x.toFixed(1))

export function Score({ value, avg }: { value: number | null | undefined; avg?: boolean }) {
  if (value === null || value === undefined) return <span class="score none">—</span>
  return <span class={`score ${scoreClass(value)}`}>{avg ? fmtAvg(value) : value}</span>
}

// Оценка 1–10; повторное нажатие на выбранную снимает её
export const Rate = ({ value, onPick }: { value: number | null; onPick: (n: number | null) => void }) => (
  <div class="rate">
    {Array.from({ length: 10 }, (_, k) => k + 1).map(n => (
      <button type="button" class={value === n ? `on ${scoreClass(n)}` : ''} onClick={() => (haptic(), onPick(value === n ? null : n))}>
        {n}
      </button>
    ))}
  </div>
)

export const Skeleton = () => (
  <>
    <div class="skeleton" />
    <div class="skeleton" />
    <div class="skeleton" />
  </>
)

// До 1280 px по длинной стороне, JPEG 0.8. Ориентацию из EXIF createImageBitmap учитывает сам.
export async function compressImage(file: File): Promise<Blob> {
  const bmp = await createImageBitmap(file)
  const k = Math.min(1, 1280 / Math.max(bmp.width, bmp.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(bmp.width * k)
  canvas.height = Math.round(bmp.height * k)
  canvas.getContext('2d')!.drawImage(bmp, 0, 0, canvas.width, canvas.height)
  return new Promise((resolve, reject) => canvas.toBlob(b => (b ? resolve(b) : reject(new Error(t.error))), 'image/jpeg', 0.8))
}

export const Empty =({ children }: { children: any }) => <p class="empty">{children}</p>
