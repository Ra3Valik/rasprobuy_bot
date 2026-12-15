// Регистрирует вебхук и кнопку меню. Имя, описания и команды — scripts/bot-profile.ts. Запуск: npm run set-webhook (нужен .env)
import { tg } from '../src/telegram.ts'

process.loadEnvFile('.env')
const url = process.env.PUBLIC_URL!

await tg('setWebhook', {
  url: `${url}bot/webhook`,
  secret_token: process.env.WEBHOOK_SECRET,
  allowed_updates: ['message', 'callback_query'],
  drop_pending_updates: true,
})
await tg('setChatMenuButton', { menu_button: { type: 'web_app', text: 'Распробуй', web_app: { url } } })
console.log('webhook:', await tg('getWebhookInfo'))
