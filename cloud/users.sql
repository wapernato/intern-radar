CREATE TABLE IF NOT EXISTS user_cards(id INTEGER PRIMARY KEY, uid INTEGER NOT NULL, url TEXT NOT NULL, title TEXT NOT NULL, applied TEXT, saved TEXT, UNIQUE(uid,url));
CREATE TABLE IF NOT EXISTS deliveries(id INTEGER PRIMARY KEY, uid INTEGER NOT NULL, url TEXT NOT NULL, title TEXT NOT NULL, attempts INTEGER DEFAULT 0, UNIQUE(uid,url));
CREATE INDEX IF NOT EXISTS deliveries_user ON deliveries(uid,id);
INSERT OR IGNORE INTO user_cards(id,uid,url,title,applied,saved) SELECT id,1,url,title,applied,saved FROM cards;
