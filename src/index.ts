import { serve } from '@hono/node-server'
import { watchFile } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { openDb } from './db.ts'
import { createApp } from './app.ts'
import { backup } from './backup.ts'
import { alertError } from './core/admin.ts'

try {
  process.loadEnvFile('.env')
} catch {}

for (const k of ['BOT_TOKEN', 'BOT_USERNAME', 'WEBHOOK_SECRET', 'PUBLIC_URL', 'IMG_SECRET', 'STORAGE_CHAT_ID']) {
  if (!process.env[k]) throw new Error(`env ${k} is not set`)
}

process.on('uncaughtException', e => alertError('uncaught', e))
process.on('unhandledRejection', e => alertError('unhandled', e))

const dbPath = process.env.DB_PATH ?? join(homedir(), 'data', 'rasprobuy.db')
const db = openDb(dbPath)
const app = createApp({
  db,
  botToken: process.env.BOT_TOKEN!,
  webhookSecret: process.env.WEBHOOK_SECRET!,
  botUsername: process.env.BOT_USERNAME!,
  appName: process.env.APP_NAME || 'app',
})

// Бэкап при старте и проверка раз в час: копия делается, если за сегодня её ещё нет
const runBackup = () => {
  try {
    if (backup(db, dbPath)) console.log('backup done')
  } catch (e) {
    alertError('backup', e)
  }
}
runBackup()
setInterval(runBackup, 3600_000).unref()

// Запасной перезапуск при деплое, когда API Alwaysdata недоступно: CI трогает метку, процесс выходит, Alwaysdata поднимает новый.
// ponytail: выход без ожидания текущих запросов, они оборвутся; graceful shutdown — если это станет заметно
watchFile('.restart', { interval: 10_000 }, (cur, prev) => cur.mtimeMs !== prev.mtimeMs && process.exit(0))

// IP и PORT выставляет Alwaysdata
serve({ fetch: app.fetch, hostname: process.env.IP || undefined, port: Number(process.env.PORT || 3000) }, info =>
  console.log(`rasprobuy listening on ${info.address}:${info.port}`),
)
