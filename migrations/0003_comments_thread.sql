-- лента вместо одного комментария на человека
CREATE TABLE comments_new (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  item_id INTEGER NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  text TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
INSERT INTO comments_new (item_id, user_id, text, created_at) SELECT item_id, user_id, text, updated_at FROM comments ORDER BY updated_at;
DROP TABLE comments;
ALTER TABLE comments_new RENAME TO comments;
CREATE INDEX idx_comments_item ON comments(item_id, id);
CREATE INDEX idx_comments_user ON comments(user_id);
