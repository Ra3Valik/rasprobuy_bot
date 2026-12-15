// Регистрирует вебхук, кнопку меню и команды бота. Запуск: npm run set-webhook (нужен .env)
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
await tg('setMyCommands', {
  commands: [
    { command: 'app', description: 'Открыть Распробуй' },
    { command: 'friends', description: 'Друзья' },
    { command: 'help', description: 'Справка' },
  ],
})
console.log('webhook:', await tg('getWebhookInfo'))
