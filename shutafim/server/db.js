// מסד הנתונים (SQLite מובנה ב-Node). תנועות כספיות, רישומי מלאי ויומן הביקורת נעולים לעריכה ולמחיקה ברמת המסד.
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';

export function openDb(file) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000; PRAGMA synchronous=FULL;');
  db.exec(SCHEMA);
  return db;
}

// הרצת פעולה בטרנזקציה אחת: או שהכול נשמר, או ששום דבר לא נשמר
export function tx(db, fn) {
  db.exec('BEGIN IMMEDIATE');
  try { const out = fn(); db.exec('COMMIT'); return out; }
  catch (e) { try { db.exec('ROLLBACK'); } catch { /* */ } throw e; }
}

const lock = (t) => `
CREATE TRIGGER IF NOT EXISTS ${t}_no_update BEFORE UPDATE ON ${t} BEGIN SELECT RAISE(ABORT, 'רשומה נעולה לעריכה'); END;
CREATE TRIGGER IF NOT EXISTS ${t}_no_delete BEFORE DELETE ON ${t} BEGIN SELECT RAISE(ABORT, 'רשומה נעולה למחיקה'); END;`;

const SCHEMA = `
CREATE TABLE IF NOT EXISTS kv(k TEXT PRIMARY KEY, v TEXT);

CREATE TABLE IF NOT EXISTS partners(id INTEGER PRIMARY KEY, name TEXT NOT NULL, profit_bp INTEGER NOT NULL DEFAULT 5000, sort INTEGER DEFAULT 0, created_at INTEGER);

CREATE TABLE IF NOT EXISTS users(
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, email TEXT, phone TEXT, login TEXT UNIQUE NOT NULL,
  role TEXT NOT NULL CHECK(role IN ('owner','partner')), partner_id INTEGER REFERENCES partners(id),
  pw TEXT NOT NULL, totp_secret TEXT, totp_on INTEGER NOT NULL DEFAULT 0, totp_step INTEGER NOT NULL DEFAULT 0, recovery TEXT DEFAULT '[]',
  secondary_admin INTEGER NOT NULL DEFAULT 0, active INTEGER NOT NULL DEFAULT 1, created_at INTEGER);
CREATE UNIQUE INDEX IF NOT EXISTS one_owner ON users(role) WHERE role='owner';

CREATE TABLE IF NOT EXISTS sessions(id TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id), stage TEXT NOT NULL DEFAULT 'full',
  created_at INTEGER, last_at INTEGER, reauth_at INTEGER DEFAULT 0, ua TEXT, ip TEXT);

CREATE TABLE IF NOT EXISTS invites(id INTEGER PRIMARY KEY, token_hash TEXT UNIQUE NOT NULL, contact_type TEXT NOT NULL, contact TEXT NOT NULL,
  name TEXT, partner_id INTEGER REFERENCES partners(id), created_by INTEGER, created_at INTEGER, expires_at INTEGER,
  used_at INTEGER, used_by INTEGER, revoked_at INTEGER, code_hash TEXT, code_at INTEGER, code_tries INTEGER DEFAULT 0, verified_at INTEGER,
  delivery TEXT, manual_code TEXT);

CREATE TABLE IF NOT EXISTS products(id INTEGER PRIMARY KEY, name TEXT NOT NULL, planned_price INTEGER NOT NULL DEFAULT 0, active INTEGER DEFAULT 1, created_at INTEGER);
CREATE TABLE IF NOT EXISTS customers(id INTEGER PRIMARY KEY, name TEXT NOT NULL, phone TEXT, note TEXT, created_at INTEGER, updated_at INTEGER);

-- יומן התנועות (רישום כפול): כל תנועה מאוזנת לאפס. תיקון = תנועת ביטול נגדית עם סיבה.
CREATE TABLE IF NOT EXISTS txns(id INTEGER PRIMARY KEY, kind TEXT NOT NULL, date TEXT NOT NULL, memo TEXT, ref_type TEXT, ref_id INTEGER,
  reverses INTEGER REFERENCES txns(id), reason TEXT, created_by INTEGER, created_at INTEGER);
CREATE INDEX IF NOT EXISTS txns_date ON txns(date);
CREATE INDEX IF NOT EXISTS txns_ref ON txns(ref_type, ref_id);
CREATE UNIQUE INDEX IF NOT EXISTS txns_one_reversal ON txns(reverses) WHERE reverses IS NOT NULL;
CREATE TABLE IF NOT EXISTS entries(id INTEGER PRIMARY KEY, txn_id INTEGER NOT NULL REFERENCES txns(id), account TEXT NOT NULL, amount INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS entries_acc ON entries(account);
CREATE INDEX IF NOT EXISTS entries_txn ON entries(txn_id);
CREATE TABLE IF NOT EXISTS inv_moves(id INTEGER PRIMARY KEY, txn_id INTEGER NOT NULL REFERENCES txns(id), product_id INTEGER NOT NULL, qty INTEGER NOT NULL, value INTEGER NOT NULL);

CREATE TABLE IF NOT EXISTS purchases(id INTEGER PRIMARY KEY, product_id INTEGER NOT NULL, date TEXT NOT NULL, qty INTEGER NOT NULL, unit_cost INTEGER NOT NULL,
  extra_cost INTEGER NOT NULL DEFAULT 0, total INTEGER NOT NULL, planned_price INTEGER, funding TEXT NOT NULL, note TEXT, attachment INTEGER,
  txn_id INTEGER, voided_at INTEGER, void_reason TEXT, created_by INTEGER, created_at INTEGER);
CREATE TABLE IF NOT EXISTS investments(id INTEGER PRIMARY KEY, partner_id INTEGER NOT NULL, date TEXT NOT NULL, amount INTEGER NOT NULL, dest TEXT NOT NULL,
  note TEXT, attachment INTEGER, txn_id INTEGER, voided_at INTEGER, void_reason TEXT, created_by INTEGER, created_at INTEGER);
CREATE TABLE IF NOT EXISTS sales(id INTEGER PRIMARY KEY, customer_id INTEGER NOT NULL REFERENCES customers(id), product_id INTEGER NOT NULL, date TEXT NOT NULL,
  qty INTEGER NOT NULL, unit_price INTEGER NOT NULL, discount INTEGER NOT NULL DEFAULT 0, net INTEGER NOT NULL, unit_cost REAL NOT NULL, cost INTEGER NOT NULL,
  seller_id INTEGER, pay_mode TEXT NOT NULL, credit_days INTEGER, note TEXT, txn_id INTEGER, returned_qty INTEGER NOT NULL DEFAULT 0,
  voided_at INTEGER, void_reason TEXT, version INTEGER NOT NULL DEFAULT 1, created_by INTEGER, created_at INTEGER);
CREATE TABLE IF NOT EXISTS installments(id INTEGER PRIMARY KEY, sale_id INTEGER NOT NULL REFERENCES sales(id), seq INTEGER NOT NULL, due_date TEXT NOT NULL,
  amount INTEGER NOT NULL, is_down INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS receipts(id INTEGER PRIMARY KEY, customer_id INTEGER NOT NULL, date TEXT NOT NULL, amount INTEGER NOT NULL, method TEXT,
  received_by INTEGER, dest TEXT NOT NULL, note TEXT, attachment INTEGER, txn_id INTEGER, voided_at INTEGER, void_reason TEXT, created_by INTEGER, created_at INTEGER);
CREATE TABLE IF NOT EXISTS allocations(id INTEGER PRIMARY KEY, receipt_id INTEGER NOT NULL REFERENCES receipts(id), installment_id INTEGER NOT NULL REFERENCES installments(id), amount INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS sale_returns(id INTEGER PRIMARY KEY, sale_id INTEGER NOT NULL, date TEXT NOT NULL, qty INTEGER NOT NULL, credit INTEGER NOT NULL,
  cost_back INTEGER NOT NULL, refund INTEGER NOT NULL, refund_source TEXT, reason TEXT, txn_id INTEGER, created_by INTEGER, created_at INTEGER);
CREATE TABLE IF NOT EXISTS transfers(id INTEGER PRIMARY KEY, partner_id INTEGER NOT NULL, date TEXT NOT NULL, amount INTEGER NOT NULL, note TEXT,
  txn_id INTEGER, voided_at INTEGER, void_reason TEXT, created_by INTEGER, created_at INTEGER);
CREATE TABLE IF NOT EXISTS expenses(id INTEGER PRIMARY KEY, date TEXT NOT NULL, amount INTEGER NOT NULL, category TEXT, description TEXT, paid_by INTEGER,
  source TEXT NOT NULL, attachment INTEGER, txn_id INTEGER, voided_at INTEGER, void_reason TEXT, version INTEGER NOT NULL DEFAULT 1, created_by INTEGER, created_at INTEGER);
CREATE TABLE IF NOT EXISTS payouts(id INTEGER PRIMARY KEY, kind TEXT NOT NULL, partner_id INTEGER NOT NULL, date TEXT NOT NULL, amount INTEGER NOT NULL,
  source TEXT NOT NULL, distribution_id INTEGER, note TEXT, attachment INTEGER, txn_id INTEGER, voided_at INTEGER, void_reason TEXT, created_by INTEGER, created_at INTEGER);

CREATE TABLE IF NOT EXISTS closings(id INTEGER PRIMARY KEY, type TEXT NOT NULL, start TEXT NOT NULL, end TEXT NOT NULL, status TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1, closed_by INTEGER, closed_at INTEGER, snapshot TEXT, recon TEXT, reopen_reason TEXT, reopened_by INTEGER, reopened_at INTEGER);
CREATE UNIQUE INDEX IF NOT EXISTS closings_start ON closings(start);
CREATE TABLE IF NOT EXISTS closing_versions(id INTEGER PRIMARY KEY, closing_id INTEGER NOT NULL, version INTEGER NOT NULL, snapshot TEXT, recon TEXT,
  distribution TEXT, reason TEXT, by_id INTEGER, by_name TEXT, at INTEGER, UNIQUE(closing_id, version));
CREATE TABLE IF NOT EXISTS distributions(id INTEGER PRIMARY KEY, closing_id INTEGER NOT NULL, version INTEGER NOT NULL, total INTEGER NOT NULL, lines TEXT NOT NULL,
  approved_by INTEGER, approved_name TEXT, approved_at INTEGER, txn_id INTEGER, UNIQUE(closing_id, version));

CREATE TABLE IF NOT EXISTS attachments(id INTEGER PRIMARY KEY, mime TEXT, size INTEGER, file TEXT NOT NULL, name TEXT, created_by INTEGER, created_at INTEGER);

CREATE TABLE IF NOT EXISTS audit(id INTEGER PRIMARY KEY, at INTEGER NOT NULL, user_id INTEGER, user_name TEXT, action TEXT NOT NULL, entity TEXT, entity_id INTEGER,
  before TEXT, after TEXT, ip TEXT, ua TEXT);
CREATE INDEX IF NOT EXISTS audit_at ON audit(at);

CREATE TABLE IF NOT EXISTS events(id INTEGER PRIMARY KEY, at INTEGER NOT NULL, actor_id INTEGER, actor_name TEXT, kind TEXT, short TEXT NOT NULL, detail TEXT,
  changes TEXT, link TEXT, seen_at INTEGER);
CREATE TRIGGER IF NOT EXISTS events_no_delete BEFORE DELETE ON events BEGIN SELECT RAISE(ABORT, 'אי אפשר למחוק היסטוריית פעולות'); END;
CREATE TRIGGER IF NOT EXISTS events_no_edit BEFORE UPDATE OF at, actor_id, actor_name, kind, short, detail, changes, link ON events BEGIN SELECT RAISE(ABORT, 'אי אפשר לערוך היסטוריית פעולות'); END;

CREATE TABLE IF NOT EXISTS push_subs(endpoint TEXT PRIMARY KEY, user_id INTEGER NOT NULL, p256dh TEXT NOT NULL, auth TEXT NOT NULL, ua TEXT, label TEXT,
  created_at INTEGER, last_at INTEGER, last_ok INTEGER, last_status INTEGER, last_err TEXT);
CREATE TABLE IF NOT EXISTS deliveries(id INTEGER PRIMARY KEY, event_id INTEGER NOT NULL, endpoint TEXT NOT NULL, label TEXT, status TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0, last_status INTEGER, last_error TEXT, next_at INTEGER, sent_at INTEGER, UNIQUE(event_id, endpoint));

CREATE TABLE IF NOT EXISTS idem(key TEXT PRIMARY KEY, user_id INTEGER, status INTEGER, body TEXT, at INTEGER);
CREATE TABLE IF NOT EXISTS backups(id INTEGER PRIMARY KEY, at INTEGER, file TEXT, size INTEGER, ok INTEGER, verify TEXT);
${lock('txns')}${lock('entries')}${lock('inv_moves')}${lock('audit')}${lock('closing_versions')}${lock('allocations')}
`;
