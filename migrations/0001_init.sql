CREATE TABLE users (
  id INTEGER PRIMARY KEY,                -- Telegram user id
  username TEXT,
  first_name TEXT NOT NULL,
  lang TEXT NOT NULL DEFAULT 'ru',
  notify INTEGER NOT NULL DEFAULT 1,     -- 0, если пользователь заблокировал бота
  is_banned INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  last_seen_at INTEGER NOT NULL
);

CREATE TABLE friendships (
  user_low INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  user_high INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,  -- user_low < user_high
  status TEXT NOT NULL CHECK (status IN ('pending','accepted')),
  requested_by INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (user_low, user_high)
);

CREATE TABLE friend_invites (
  token TEXT PRIMARY KEY,                -- случайная строка, 16 символов
  owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL
);

CREATE TABLE lists (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  public_id TEXT NOT NULL UNIQUE,        -- nanoid, 10 символов, для ссылок
  owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  description TEXT,
  visibility TEXT NOT NULL DEFAULT 'private' CHECK (visibility IN ('public','private')),
  is_hidden INTEGER NOT NULL DEFAULT 0,  -- скрыт модератором
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX idx_lists_owner ON lists(owner_id);
CREATE INDEX idx_lists_catalog ON lists(visibility, is_hidden, updated_at DESC);

CREATE TABLE list_members (              -- владелец здесь не хранится
  list_id INTEGER NOT NULL REFERENCES lists(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status TEXT NOT NULL CHECK (status IN ('invited','active')),
  invited_by INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (list_id, user_id)
);
CREATE INDEX idx_members_user ON list_members(user_id);

CREATE TABLE categories (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  list_id INTEGER NOT NULL REFERENCES lists(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  emoji TEXT,
  position INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_categories_list ON categories(list_id, position);

CREATE TABLE items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  list_id INTEGER NOT NULL REFERENCES lists(id) ON DELETE CASCADE,   -- денормализация для проверки прав
  category_id INTEGER NOT NULL REFERENCES categories(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  note TEXT,
  image_file_id TEXT,
  image_unique_id TEXT,
  image_message_id INTEGER,              -- сообщение в хранилище, чтобы удалить при удалении варианта
  created_by INTEGER NOT NULL REFERENCES users(id),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX idx_items_category ON items(category_id);
CREATE INDEX idx_items_list ON items(list_id);

CREATE TABLE ratings (
  item_id INTEGER NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  score INTEGER NOT NULL CHECK (score BETWEEN 1 AND 10),
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (item_id, user_id)
);
CREATE INDEX idx_ratings_user ON ratings(user_id);

CREATE TABLE reports (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  list_id INTEGER NOT NULL REFERENCES lists(id) ON DELETE CASCADE,
  reporter_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  reason TEXT,
  created_at INTEGER NOT NULL,
  UNIQUE (list_id, reporter_id)
);
