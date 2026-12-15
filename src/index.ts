import { serve } from '@hono/node-server'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { openDb } from './db.ts'
import { createApp } from './app.ts'

try {
  process.loadEnvFile('.env')
} catch {}

for (const k of ['BOT_TOKEN', 'BOT_USERNAME', 'WEBHOOK_SECRET', 'PUBLIC_URL', 'IMG_SECRET', 'STORAGE_CHAT_ID']) {
  if (!process.env[k]) throw new Error(`env ${k} is not set`)
}

const db = openDb(process.env.DB_PATH ?? join(homedir(), 'data', 'rasprobuy.db'))
const app = createApp({
  db,
  botToken: process.env.BOT_TOKEN!,
  webhookSecret: process.env.WEBHOOK_SECRET!,
  botUsername: process.env.BOT_USERNAME!,
  appName: process.env.APP_NAME || 'app',
})

// IP и PORT выставляет Alwaysdata
serve({ fetch: app.fetch, hostname: process.env.IP || undefined, port: Number(process.env.PORT || 3000) }, info =>
  console.log(`rasprobuy listening on ${info.address}:${info.port}`),
)
