# Распробуй

Telegram-бот со списками того, что вы пробовали, и оценками 1–10. Весь интерфейс в Mini App. ТЗ: [Rasprobuy-TZ.md](Rasprobuy-TZ.md).

Стек: Node.js 26, Hono, `node:sqlite`, Preact + Vite. Сервер собирается в один файл `dist/server.js`, на сервере `npm install` не нужен.

## Разработка

```sh
npm i
npm test            # vitest, SQLite :memory:
npm run typecheck
npm run build       # dist/web (Mini App) + dist/server.js
cp .env.example .env   # заполнить, DB_PATH=./rasprobuy.db
npm start           # http://localhost:3000
```

Mini App работает только внутри Telegram (нужен `initData`). Для проверки на телефоне — туннель (`cloudflared tunnel --url http://localhost:3000`) и его адрес в `PUBLIC_URL` тестового бота.

## Развёртывание

### 1. BotFather

1. `/newbot` → имя «Распробуй», username `rasprobuy_bot`. Токен → `BOT_TOKEN`.
2. `/newapp` → выбрать бота, название «Распробуй», короткое имя `app` (→ `APP_NAME` в `.env`), URL = `PUBLIC_URL`. Username бота → `BOT_USERNAME`. Ссылки на списки будут вида `t.me/rasprobuy_bot/app?startapp=l_<id>`.
3. Аватарка: `/setuserpic` → [`assets/avatar.png`](assets/avatar.png) (640×640).
4. Поля Mini App в `/newapp`:
   - название: **Распробуй**
   - описание: _Списки вкусного с оценками от 1 до 10: что понравилось, что нет — и чем поделиться с друзьями._
   - картинка 640×360: [`assets/cover.png`](assets/cover.png). Её же можно поставить в `/setdescriptionpic` — она покажется в пустом чате над описанием.
   - демо 640×360, 17 с: [`assets/demo.gif`](assets/demo.gif) или [`assets/demo.mp4`](assets/demo.mp4) — снято с настоящего приложения на демо-данных.
5. Имя, описание, короткое описание и команды: `npm run bot-profile` (тексты в `scripts/bot-profile.ts`). Кнопку меню ставит `npm run set-webhook` (раздел 5 ниже).

Картинки нарисованы в SVG (`assets/*.svg`), PNG получены рендером в браузере в точном размере.

### 2. Канал-хранилище картинок

Сюда бот складывает фото вариантов: на диске сервера их нет, в базе только `file_id` и `message_id`.

Создать приватный канал или группу, добавить бота администратором (публикация и удаление сообщений), отправить туда любое сообщение. Пока вебхук не установлен, ID виден в `https://api.telegram.org/bot<токен>/getUpdates` → `chat.id` → `STORAGE_CHAT_ID`.

Если это обычная группа (ID вида `-5…`), Telegram может превратить её в супергруппу (например, при смене настроек истории), и ID сменится на `-100…` — тогда загрузка фото начнёт падать, ID нужно обновить. У канала такой проблемы нет.

### 3. Сайт на Alwaysdata (аккаунт `gdze-hata`, второй сайт, «Где хата» не трогаем)

- Web → Sites → Add a site. Тип **Node.js** (или User program).
- Адрес: `gdze-hata.alwaysdata.net/rasprobuy`, включить **path_trim**.
- Команда: `node --max-old-space-size=64 dist/server.js`, рабочая директория `~/rasprobuy`.
- **max_idle_time = 0** (иначе холодный старт при первом открытии).
- ID сайта добавить в `~/.deploy.env` на сервере: `RASPROBUY_SITE_ID=<id>` (рядом с `ALWAYSDATA_API_TOKEN`).

### 4. `.env` на сервере

```sh
ssh gdze-hata@ssh-gdze-hata.alwaysdata.net
mkdir -p ~/rasprobuy && nano ~/rasprobuy/.env   # по образцу .env.example
chmod 600 ~/rasprobuy/.env
```

`PUBLIC_URL` обязательно со слешем на конце: `https://gdze-hata.alwaysdata.net/rasprobuy/`. Секреты: `openssl rand -hex 32` (для `WEBHOOK_SECRET` допустимы только `A-Z a-z 0-9 _ -`).

### 5. GitHub и первый деплой

- Secrets: `SSH_HOST`, `SSH_USER`, `SSH_KEY`, `SSH_KNOWN_HOSTS` — те же, что у «Где хата».
- Variables: `DEPLOY_ENABLED=true`.
- Push в `main` → тесты, сборка, `rsync` `dist/` и `migrations/` в `~/rasprobuy`, перезапуск через API, проверка `/health`.
- Один раз локально с боевым `.env`: `npm run set-webhook` — вебхук, кнопка меню, команды.

Проверка: `curl https://gdze-hata.alwaysdata.net/rasprobuy/health` → `ok`, «Где хата» тоже отвечает на свой `/health`.

## Ресурсы

Замер RSS под нагрузкой и размер базы — на этапе 6.
