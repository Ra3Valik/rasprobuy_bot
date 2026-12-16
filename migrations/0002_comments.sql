-- ponytail: один комментарий от человека на вариант («почему так оценил»); треды — если попросят обсуждения
CREATE TABLE comments (
  item_id INTEGER NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  text TEXT NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (item_id, user_id)
);
CREATE INDEX idx_comments_user ON comments(user_id);
