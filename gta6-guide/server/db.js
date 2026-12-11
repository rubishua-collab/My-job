// מסד נתונים קבוע (SQLite מובנה ב־Node). כל התוכן, המקורות, ההתקדמות והסיכות נשמרים כאן.
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';

const DATA_DIR = process.env.DATA_DIR || path.resolve('data');
fs.mkdirSync(DATA_DIR, { recursive: true });
export const DB_FILE = process.env.DB_FILE || path.join(DATA_DIR, 'gta6-guide.sqlite');
export const db = new DatabaseSync(DB_FILE);
db.exec('PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;');

db.exec(`
CREATE TABLE IF NOT EXISTS sources(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  url TEXT NOT NULL UNIQUE,
  kind TEXT NOT NULL DEFAULT 'user',          -- official | user
  enabled INTEGER NOT NULL DEFAULT 1,
  map_allowed INTEGER NOT NULL DEFAULT 0,     -- המקור מתיר הצגת מפה/שכבות באפליקציה
  created_at TEXT NOT NULL,
  last_checked_at TEXT, last_ok_at TEXT, last_error TEXT,
  last_status TEXT, last_pages INTEGER DEFAULT 0, last_records INTEGER DEFAULT 0, method TEXT
);
CREATE TABLE IF NOT EXISTS pages(
  url TEXT PRIMARY KEY,
  source_id INTEGER NOT NULL,
  kind TEXT NOT NULL,                          -- article | guide | official
  title TEXT, summary_he TEXT, text TEXT,
  published_at TEXT, modified_at TEXT,
  hash TEXT, first_seen_at TEXT NOT NULL, checked_at TEXT NOT NULL, changed_at TEXT,
  game_ok INTEGER NOT NULL DEFAULT 1, reject_reason TEXT
);
CREATE TABLE IF NOT EXISTS records(
  source_id INTEGER NOT NULL,
  page_url TEXT NOT NULL,
  type TEXT NOT NULL,
  key TEXT NOT NULL,
  data TEXT NOT NULL,
  published_at TEXT, modified_at TEXT, checked_at TEXT NOT NULL,
  changed_at TEXT,                             -- מתי התוכן של הרשומה השתנה בפועל במקור
  PRIMARY KEY(source_id, type, key)
);
CREATE TABLE IF NOT EXISTS entities(
  id TEXT PRIMARY KEY,                         -- type:key — מזהה יציב, כדי שהסימונים שלי יישמרו בעדכונים
  type TEXT NOT NULL,
  data TEXT NOT NULL,
  verify_level TEXT NOT NULL,                  -- official | multi | single
  sources TEXT NOT NULL,
  first_seen_at TEXT NOT NULL, updated_at TEXT NOT NULL, checked_at TEXT NOT NULL,
  removed INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS news(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  dedup_key TEXT NOT NULL UNIQUE,
  topic TEXT NOT NULL,
  title_he TEXT NOT NULL, changed_he TEXT NOT NULL, why_he TEXT NOT NULL,
  link_type TEXT, link_id TEXT,
  date TEXT NOT NULL, sources TEXT NOT NULL DEFAULT '[]', created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS checks(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  trigger TEXT NOT NULL, started_at TEXT NOT NULL, finished_at TEXT,
  ok INTEGER, summary TEXT
);
CREATE TABLE IF NOT EXISTS devices(
  id TEXT PRIMARY KEY, state TEXT NOT NULL DEFAULT '{}', updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS marks(
  device TEXT NOT NULL, entity_id TEXT NOT NULL, kind TEXT NOT NULL, at TEXT NOT NULL,
  PRIMARY KEY(device, entity_id, kind)
);
CREATE TABLE IF NOT EXISTS pins(
  id INTEGER PRIMARY KEY AUTOINCREMENT, device TEXT NOT NULL,
  x REAL NOT NULL, y REAL NOT NULL, note TEXT, created_at TEXT NOT NULL
);
`);

export const now = () => new Date().toISOString();
export const J = (s, d = null) => { try { return s == null ? d : JSON.parse(s); } catch { return d; } };

export function tx(fn) {
  db.exec('BEGIN');
  try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; }
}

// המקורות הרשמיים נרשמים תמיד
export const OFFICIAL_SOURCES = [
  { name: 'Rockstar Games — עמוד GTA VI הרשמי', url: 'https://www.rockstargames.com/VI' },
  { name: 'Rockstar Newswire', url: 'https://www.rockstargames.com/newswire' },
];
for (const s of OFFICIAL_SOURCES) {
  db.prepare(`INSERT OR IGNORE INTO sources(name,url,kind,created_at) VALUES(?,?,'official',?)`).run(s.name, s.url, now());
}
