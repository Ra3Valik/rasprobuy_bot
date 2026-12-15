// Имя, описания и команды бота. Запуск: npm run bot-profile (нужен .env).
// Аватарку и картинку Mini App Bot API ставить не умеет — их загружают в BotFather (см. README).
import { tg } from '../src/telegram.ts'
import { adminIds } from '../src/core/admin.ts'

process.loadEnvFile('.env')

export const NAME = 'Распробуй'

// «Что умеет этот бот?» — видно в пустом чате до нажатия «Старт», до 512 символов
export const DESCRIPTION = `Распробуй — ваша книга вкусов.

🍰 Заводите списки: торты, кофейни, сыры, вино — что угодно
⭐ Оценивайте от 1 до 10, добавляйте фото и заметки
❤️ «Любимое» подскажет, что взять снова, «Не понравилось» — чего избегать
👥 Закрытые списки — для друзей: все видят оценки друг друга
🌍 Открытые — для всех: оценка автора и средняя остальных

Нажмите «Старт», чтобы открыть приложение.`

// Профиль бота и превью ссылки, до 120 символов
export const SHORT_DESCRIPTION = 'Списки того, что вы пробовали, с оценками от 1 до 10. Помните, что понравилось, и делитесь с друзьями.'

export const COMMANDS = [
  { command: 'app', description: 'Открыть Распробуй' },
  { command: 'friends', description: 'Друзья и запросы' },
  { command: 'help', description: 'Что умеет бот' },
]

if (DESCRIPTION.length > 512 || SHORT_DESCRIPTION.length > 120) throw new Error('описание длиннее лимита Telegram')

await tg('setMyName', { name: NAME })
await tg('setMyDescription', { description: DESCRIPTION })
await tg('setMyShortDescription', { short_description: SHORT_DESCRIPTION })
await tg('setMyCommands', { commands: COMMANDS })
// админам в меню видна ещё /stats
for (const chat_id of adminIds())
  await tg('setMyCommands', { commands: [...COMMANDS, { command: 'stats', description: 'Статистика' }], scope: { type: 'chat', chat_id } })
console.log('профиль бота обновлён')
