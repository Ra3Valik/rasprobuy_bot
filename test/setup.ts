import { beforeEach, vi } from 'vitest'
import { tgCalls } from './helpers.ts'

// Ни один тест не ходит в настоящий Telegram: вызовы Bot API записываются в tgCalls
beforeEach(() => {
  tgCalls.length = 0
  process.env.PUBLIC_URL = 'https://x/'
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      tgCalls.push({ method: String(url).split('/').pop()!, body: typeof init?.body === 'string' ? JSON.parse(init.body) : init?.body })
      return new Response(JSON.stringify({ ok: true, result: true }))
    }),
  )
})
