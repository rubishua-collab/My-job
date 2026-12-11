// מסד הנתונים (SQLite מובנה ב-Node). תנועות כספיות, רישומי מלאי ויומן הביקורת נעולים לעריכה ולמחיקה ברמת המסד.
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';

export function openDb(file) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000; PRAGMA synchronous=FULL;');
  snapshotBeforeEmailAuth(db, file);
  snapshotBefore(db, file, 'recycle_bin', 'pre-data-management');
  snapshotBeforeCol(db, file, 'expenses', 'charge_amount', 'pre-sale-expenses');
  snapshotBefore(db, file, 'cycles', 'pre-capital-payback');
  snapshotBefore(db, file, 'invite_links', 'pre-invite-repair');
  snapshotBeforeCol(db, file, 'invites', 'verified_channel', 'pre-whatsapp-invites');
  snapshotBefore(db, file, 'routings', 'pre-money-routing');
  snapshotBefore(db, file, 'shipments', 'pre-shipments');
  db.exec(SCHEMA);
  migrate(db);
  return db;
}

// גיבוי מלא של המסד לפני המעבר לאימות בדוא״ל (פעם אחת): <תיקיית הנתונים>/rollback/pre-email-auth-<זמן>.sqlite
// מאפשר חזרה לגרסה הקודמת: עוצרים את השירות, מחזירים את הקובץ במקום shutafim.sqlite ופורסים את הגרסה הקודמת.
function snapshotBeforeEmailAuth(db, file) {
  const has = (t) => db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(t);
  if (!has('users') || has('email_codes')) return; // מסד חדש, או שהמעבר כבר בוצע
  const dir = path.join(path.dirname(file), 'rollback');
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const out = path.join(dir, `pre-email-auth-${new Date().toISOString().replace(/[:.]/g, '-')}.sqlite`);
  db.exec(`VACUUM INTO '${out.replace(/'/g, "''")}'`);
  fs.chmodSync(out, 0o600);
  console.log('גיבוי לפני המעבר לאימות בדוא״ל נשמר:', out);
}

// גיבוי מלא לפני שדרוג שמוסיף טבלה (פעם אחת לכל שדרוג): rollback/<שם>-<זמן>.sqlite
function snapshotBefore(db, file, marker, name) {
  const has = (t) => db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(t);
  if (!has('users') || has(marker)) return;
  const dir = path.join(path.dirname(file), 'rollback');
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const out = path.join(dir, `${name}-${new Date().toISOString().replace(/[:.]/g, '-')}.sqlite`);
  db.exec(`VACUUM INTO '${out.replace(/'/g, "''")}'`);
  fs.chmodSync(out, 0o600);
  console.log('גיבוי לפני השדרוג נשמר:', out);
}

// גיבוי מלא לפני שדרוג שמוסיף עמודה לטבלה קיימת (פעם אחת)
function snapshotBeforeCol(db, file, table, col, name) {
  const has = db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(table);
  if (!has || db.prepare(`PRAGMA table_info(${table})`).all().some(c => c.name === col)) return;
  const dir = path.join(path.dirname(file), 'rollback');
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const out = path.join(dir, `${name}-${new Date().toISOString().replace(/[:.]/g, '-')}.sqlite`);
  db.exec(`VACUUM INTO '${out.replace(/'/g, "''")}'`);
  fs.chmodSync(out, 0o600);
  console.log('גיבוי לפני השדרוג נשמר:', out);
}

// הוספת עמודות לטבלאות קיימות (מסד שנוצר לפני השדרוג) — בלי לגעת בנתונים
function addCol(db, table, col, def) {
  if (!db.prepare(`PRAGMA table_info(${table})`).all().some(c => c.name === col)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${def}`);
}
function migrate(db) {
  addCol(db, 'purchases', 'supplier_id', 'INTEGER');
  addCol(db, 'purchases', 'buyer_id', 'INTEGER');
  addCol(db, 'purchases', 'location_id', 'INTEGER');
  addCol(db, 'purchases', 'doc_no', 'TEXT');
  addCol(db, 'purchases', 'supplier_due', 'INTEGER NOT NULL DEFAULT 0');
  addCol(db, 'purchases', 'version', 'INTEGER NOT NULL DEFAULT 1');
  addCol(db, 'purchases', 'supplier_due_date', 'TEXT');
  addCol(db, 'products', 'low_stock', 'INTEGER NOT NULL DEFAULT 0');
  addCol(db, 'supplier_returns', 'attachment', 'INTEGER');
  // קבלות, הרשאות, בקשות אישור ומעקב חיבורים
  addCol(db, 'receipts', 'paid_at', 'INTEGER');
  // הזמנות בדוא״ל עם קוד: תפקיד, תוקף הקוד, מכסת שליחות ומעקב מסירה מול ספק הדיוור
  for (const [c, d] of [['role', 'TEXT'], ['code_expires', 'INTEGER'], ['sends', 'TEXT'], ['mail_status', 'TEXT'], ['mail_id', 'TEXT'], ['mail_error', 'TEXT'], ['mail_note', 'TEXT'], ['mail_at', 'INTEGER'], ['mail_checked', 'INTEGER']]) addCol(db, 'invites', c, d);
  db.exec('UPDATE invites SET manual_code=NULL WHERE manual_code IS NOT NULL');
  // אימות בדוא״ל: כתובת מאומתת לכל משתמש. מפתחות אפליקציה שלא הושלמה הגדרתם (כולל מפתח שנחשף) — נמחקים,
  // וחיבורים שעוד לא השלימו את ההגדרה הישנה מנותקים. אפליקציה פעילה נמחקת אוטומטית בכניסה הראשונה עם קוד מהדוא״ל.
  addCol(db, 'users', 'email_verified_at', 'INTEGER');
  db.exec("UPDATE users SET totp_secret=NULL, totp_step=0 WHERE totp_on=0 AND totp_secret IS NOT NULL");
  db.exec("DELETE FROM sessions WHERE stage<>'full'");
  addCol(db, 'users', 'username', 'TEXT');
  db.exec("CREATE UNIQUE INDEX IF NOT EXISTS users_username ON users(username) WHERE username IS NOT NULL");
  addCol(db, 'sessions', 'active_at', 'INTEGER');
  addCol(db, 'sessions', 'seen_at', 'INTEGER');
  addCol(db, 'events', 'for_user', 'INTEGER');
  addCol(db, 'audit', 'request_id', 'INTEGER');
  addCol(db, 'audit', 'approved_by', 'INTEGER');
  addCol(db, 'audit', 'approved_name', 'TEXT');
  addCol(db, 'audit', 'customer_id', 'INTEGER');
  addCol(db, 'audit', 'link', 'TEXT');
  db.exec(`
CREATE TABLE IF NOT EXISTS receipt_docs(id INTEGER PRIMARY KEY, receipt_id INTEGER UNIQUE NOT NULL REFERENCES receipts(id), customer_id INTEGER NOT NULL,
  issued_at INTEGER NOT NULL, paid_at INTEGER NOT NULL, snapshot TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'valid', voided_at INTEGER, void_reason TEXT,
  external_no TEXT, external_url TEXT);
CREATE TRIGGER IF NOT EXISTS receipt_docs_no_delete BEFORE DELETE ON receipt_docs BEGIN SELECT RAISE(ABORT, 'קבלה לא נמחקת'); END;
CREATE TRIGGER IF NOT EXISTS receipt_docs_no_edit BEFORE UPDATE OF receipt_id, customer_id, issued_at, paid_at, snapshot ON receipt_docs BEGIN SELECT RAISE(ABORT, 'קבלה שהופקה נעולה לעריכה'); END;
CREATE TABLE IF NOT EXISTS requests(id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL, kind TEXT NOT NULL DEFAULT 'action', status TEXT NOT NULL,
  title TEXT, customer_id INTEGER, version INTEGER NOT NULL DEFAULT 1, created_at INTEGER, submitted_at INTEGER, updated_at INTEGER,
  decided_at INTEGER, decided_by INTEGER, decision_note TEXT, result TEXT, access TEXT);
CREATE INDEX IF NOT EXISTS requests_status ON requests(status);
CREATE TABLE IF NOT EXISTS request_items(id INTEGER PRIMARY KEY, request_id INTEGER NOT NULL REFERENCES requests(id), seq INTEGER NOT NULL, method TEXT NOT NULL,
  path TEXT NOT NULL, body TEXT NOT NULL, summary TEXT, link TEXT, customer_id INTEGER, business_date TEXT, created_at INTEGER, removed_at INTEGER);
CREATE TABLE IF NOT EXISTS request_log(id INTEGER PRIMARY KEY, request_id INTEGER NOT NULL, at INTEGER NOT NULL, user_id INTEGER, user_name TEXT,
  action TEXT NOT NULL, note TEXT, version INTEGER, data TEXT);
CREATE TRIGGER IF NOT EXISTS request_log_no_update BEFORE UPDATE ON request_log BEGIN SELECT RAISE(ABORT, 'היסטוריית הבקשה נעולה'); END;
CREATE TRIGGER IF NOT EXISTS request_log_no_delete BEFORE DELETE ON request_log BEGIN SELECT RAISE(ABORT, 'היסטוריית הבקשה נעולה'); END;
CREATE TRIGGER IF NOT EXISTS requests_no_delete BEFORE DELETE ON requests BEGIN SELECT RAISE(ABORT, 'בקשה לא נמחקת'); END;
CREATE TABLE IF NOT EXISTS access_grants(id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL, resource TEXT NOT NULL, from_date TEXT, to_date TEXT,
  expires_at INTEGER NOT NULL, request_id INTEGER, created_at INTEGER, revoked_at INTEGER);
CREATE TABLE IF NOT EXISTS password_resets(id INTEGER PRIMARY KEY, token_hash TEXT UNIQUE NOT NULL, user_id INTEGER NOT NULL, created_by INTEGER,
  created_at INTEGER, expires_at INTEGER, used_at INTEGER, revoked_at INTEGER);
`);
  addCol(db, 'sales', 'from_loc', 'INTEGER');
  addCol(db, 'sale_returns', 'to_loc', 'INTEGER');
  addCol(db, 'expenses', 'sale_id', 'INTEGER');
  addCol(db, 'expenses', 'customer_id', 'INTEGER');
  addCol(db, 'expenses', 'charge', 'INTEGER NOT NULL DEFAULT 0');
  addCol(db, 'expenses', 'charge_txn_id', 'INTEGER');
  addCol(db, 'expenses', 'charge_inst_id', 'INTEGER');
  // הוצאות ברמת העסקה: שעה, למי שולם, אמצעי תשלום, החלק שהלקוח נושא בו (0 = על חשבון העסק)
  addCol(db, 'expenses', 'time', 'TEXT');
  addCol(db, 'expenses', 'payee', 'TEXT');
  addCol(db, 'expenses', 'method', 'TEXT');
  addCol(db, 'expenses', 'charge_amount', 'INTEGER NOT NULL DEFAULT 0');
  db.exec('UPDATE expenses SET charge_amount=amount WHERE charge=1 AND charge_amount=0');
  db.exec('CREATE INDEX IF NOT EXISTS expenses_sale ON expenses(sale_id)');
  db.exec('CREATE INDEX IF NOT EXISTS expenses_customer ON expenses(customer_id)');
  db.exec('CREATE INDEX IF NOT EXISTS expenses_sale ON expenses(sale_id)');
  // ניהול נתונים: ארכיון, מחיקה רכה (סל מחזור), פרטי לקוח נוספים, מצב משתמש והזמנות שנמחקו, תיקוני קבלות
  for (const t of ['customers', 'products', 'suppliers']) { addCol(db, t, 'archived_at', 'INTEGER'); addCol(db, t, 'deleted_at', 'INTEGER'); }
  addCol(db, 'customers', 'address', 'TEXT');
  addCol(db, 'customers', 'partner_id', 'INTEGER');
  addCol(db, 'customers', 'version', 'INTEGER NOT NULL DEFAULT 1');
  addCol(db, 'users', 'deleted_at', 'INTEGER');
  addCol(db, 'users', 'block_kind', 'TEXT');
  addCol(db, 'users', 'block_reason', 'TEXT');
  addCol(db, 'users', 'last_login_at', 'INTEGER');
  addCol(db, 'invites', 'deleted_at', 'INTEGER');
  for (const [c, d] of [['ticket_hash', 'TEXT'], ['ticket_expires', 'INTEGER'], ['last_attempt_at', 'INTEGER'], ['last_fail', 'TEXT']]) addCol(db, 'invites', c, d);
  // הזמנה בוואטסאפ ואימות בוואטסאפ או בדוא״ל: טלפון המוזמן, ערוץ ההזמנה, ערוץ האימות שהצליח, וכתובת שהמוזמן הזין בעצמו (ממתינה לאישור המנהל)
  for (const [c, d] of [['phone', 'TEXT'], ['invite_channel', 'TEXT'], ['wa_at', 'INTEGER'], ['verified_channel', 'TEXT'], ['verified_dest', 'TEXT'], ['claim_email', 'TEXT'], ['claim_at', 'INTEGER'], ['pending_user', 'TEXT'], ['pending_username', 'TEXT']]) addCol(db, 'invites', c, d);
  addCol(db, 'receipts', 'replaces', 'INTEGER');
  addCol(db, 'receipts', 'replaced_by', 'INTEGER');
  addCol(db, 'payouts', 'replaces', 'INTEGER');
  addCol(db, 'transfers', 'replaces', 'INTEGER');
  db.exec("UPDATE users SET last_login_at=(SELECT MAX(created_at) FROM sessions WHERE user_id=users.id) WHERE last_login_at IS NULL");
  // החזר השקעה והתחשבנות: מחזורי השקעה, מחזיקי כסף (עובדים / גורמים אחרים), העברות כסף פנימיות, מסלול התקבול והתחשבנויות שאושרו
  db.exec(`
-- הזמנות: כל קישור שנשלח (נשאר תקף כל עוד ההזמנה בתוקף), כל קוד שנשלח (רק HMAC) וכל ניסיון של המוזמן (בלי קודים)
CREATE TABLE IF NOT EXISTS invite_links(id INTEGER PRIMARY KEY, invite_id INTEGER NOT NULL, token_hash TEXT UNIQUE NOT NULL, created_at INTEGER, revoked_at INTEGER);
CREATE INDEX IF NOT EXISTS invite_links_inv ON invite_links(invite_id);
CREATE TABLE IF NOT EXISTS invite_codes(id INTEGER PRIMARY KEY, invite_id INTEGER NOT NULL, code_hash TEXT NOT NULL, created_at INTEGER, expires_at INTEGER,
  status TEXT NOT NULL DEFAULT 'active', tries INTEGER NOT NULL DEFAULT 0, used_at INTEGER, by_whom TEXT);
CREATE INDEX IF NOT EXISTS invite_codes_inv ON invite_codes(invite_id, code_hash);
CREATE TABLE IF NOT EXISTS invite_attempts(id INTEGER PRIMARY KEY, invite_id INTEGER NOT NULL, at INTEGER NOT NULL, kind TEXT NOT NULL, ok INTEGER NOT NULL, reason TEXT, ip TEXT, device TEXT);
CREATE INDEX IF NOT EXISTS invite_attempts_inv ON invite_attempts(invite_id, at);
CREATE TABLE IF NOT EXISTS cycles(id INTEGER PRIMARY KEY, name TEXT NOT NULL, start_date TEXT NOT NULL, note TEXT, created_by INTEGER, created_at INTEGER);
CREATE TABLE IF NOT EXISTS holders(id INTEGER PRIMARY KEY, name TEXT NOT NULL, kind TEXT NOT NULL DEFAULT 'employee', phone TEXT, active INTEGER NOT NULL DEFAULT 1, created_by INTEGER, created_at INTEGER);
CREATE TABLE IF NOT EXISTS money_moves(id INTEGER PRIMARY KEY, date TEXT NOT NULL, time TEXT, from_acc TEXT NOT NULL, to_acc TEXT NOT NULL, amount INTEGER NOT NULL CHECK(amount>0),
  note TEXT, attachment INTEGER, txn_id INTEGER, voided_at INTEGER, void_reason TEXT, created_by INTEGER, created_at INTEGER);
CREATE TABLE IF NOT EXISTS settlements(id INTEGER PRIMARY KEY, at INTEGER NOT NULL, date TEXT NOT NULL, amount INTEGER NOT NULL DEFAULT 0, snapshot TEXT NOT NULL, note TEXT,
  txn_id INTEGER, by_id INTEGER, by_name TEXT, voided_at INTEGER);
CREATE TRIGGER IF NOT EXISTS settlements_no_delete BEFORE DELETE ON settlements BEGIN SELECT RAISE(ABORT, 'התחשבנות שאושרה לא נמחקת'); END;
CREATE TRIGGER IF NOT EXISTS settlements_no_edit BEFORE UPDATE OF at, date, amount, snapshot, by_id ON settlements BEGIN SELECT RAISE(ABORT, 'התחשבנות שאושרה נעולה לעריכה'); END;
`);
  addCol(db, 'purchases', 'cycle_id', 'INTEGER');
  addCol(db, 'receipts', 'collector', 'TEXT');
  addCol(db, 'receipts', 'dest_acc', 'TEXT');
  addCol(db, 'receipts', 'pay_type', 'TEXT');
  db.exec("UPDATE receipts SET collector='p:'||received_by WHERE collector IS NULL AND received_by IS NOT NULL");
  db.exec("UPDATE receipts SET dest_acc=CASE WHEN dest='held' THEN 'held:'||received_by ELSE 'cash' END WHERE dest_acc IS NULL");
  // קישורים של הזמנות קיימות עוברים לטבלת הקישורים (כדי שלא יפסיקו לעבוד)
  db.exec("INSERT OR IGNORE INTO invite_links(invite_id,token_hash,created_at) SELECT id, token_hash, COALESCE(mail_at, created_at) FROM invites WHERE id NOT IN (SELECT invite_id FROM invite_links)");
  // הקוד הפעיל של הזמנות קיימות נרשם בהיסטוריית הקודים
  db.exec("INSERT INTO invite_codes(invite_id,code_hash,created_at,expires_at,status) SELECT id, code_hash, code_at, code_expires, 'active' FROM invites WHERE code_hash IS NOT NULL AND id NOT IN (SELECT invite_id FROM invite_codes)");
  addCol(db, 'invite_codes', 'channel', 'TEXT');
  addCol(db, 'invite_codes', 'dest', 'TEXT');
  db.exec("UPDATE invite_codes SET channel='email' WHERE channel IS NULL");
  // ניתוב כספים: כל תקבול מלקוח מתחלק למטרות (החזר מלאי, הוצאות, השקעה, רווח, הפקדה). שותף מציע — המנהל הראשי מאשר.
  addCol(db, 'payouts', 'category', 'TEXT');
  addCol(db, 'payouts', 'routing_line_id', 'INTEGER');
  addCol(db, 'money_moves', 'routing_line_id', 'INTEGER');
  db.exec(ROUTING_SCHEMA);
  // תקבולים שנרשמו לפני השדרוג נחשבים כמטופלים (לא ״ממתינים לניתוב״)
  if (!db.prepare("SELECT 1 FROM kv WHERE k='routing_since'").get()) db.prepare("INSERT INTO kv(k,v) VALUES('routing_since',?)").run(JSON.stringify(Date.now()));
  // משלוח וגבייה למכירה: מי שלח, כמה נגבה, דמי השליח, ומעקב אחרי הכסף של כל גבייה עד שהגיע ליעדו
  addCol(db, 'expenses', 'holder_id', 'INTEGER');
  addCol(db, 'money_moves', 'delivery_id', 'INTEGER');
  db.exec(`CREATE TABLE IF NOT EXISTS shipments(id INTEGER PRIMARY KEY, sale_id INTEGER NOT NULL REFERENCES sales(id), courier_id INTEGER NOT NULL REFERENCES holders(id),
    manager_id INTEGER REFERENCES partners(id), date TEXT NOT NULL, cost INTEGER NOT NULL DEFAULT 0 CHECK(cost>=0),
    fee_mode TEXT NOT NULL CHECK(fee_mode IN ('collection','pocket','held','cash','none')), fee_payer INTEGER,
    receipt_id INTEGER REFERENCES receipts(id), expense_id INTEGER REFERENCES expenses(id), note TEXT, idem TEXT UNIQUE,
    created_by INTEGER, created_at INTEGER, voided_at INTEGER, void_reason TEXT);
  CREATE INDEX IF NOT EXISTS shipments_sale ON shipments(sale_id);
  CREATE UNIQUE INDEX IF NOT EXISTS shipments_receipt ON shipments(receipt_id) WHERE receipt_id IS NOT NULL;
  CREATE INDEX IF NOT EXISTS money_moves_delivery ON money_moves(delivery_id);
  CREATE TRIGGER IF NOT EXISTS shipments_no_delete BEFORE DELETE ON shipments BEGIN SELECT RAISE(ABORT, 'רשומת משלוח לא נמחקת'); END;`);
}

const ROUTING_SCHEMA = `
CREATE TABLE IF NOT EXISTS routings(id INTEGER PRIMARY KEY, receipt_id INTEGER REFERENCES receipts(id), kind TEXT NOT NULL DEFAULT 'route' CHECK(kind IN ('route','transfer')),
  line_id INTEGER, src_acc TEXT NOT NULL, amount INTEGER NOT NULL CHECK(amount>0),
  status TEXT NOT NULL CHECK(status IN ('pending','approved','rejected','cancelled','reversed')),
  proposed_by INTEGER NOT NULL, proposed_name TEXT, proposed_at INTEGER NOT NULL, note TEXT,
  decided_by INTEGER, decided_name TEXT, decided_at INTEGER, reason TEXT, decision_note TEXT, original TEXT, before_snap TEXT, after_snap TEXT,
  reversed_by INTEGER, reversed_at INTEGER, reverse_reason TEXT, idem TEXT UNIQUE, version INTEGER NOT NULL DEFAULT 1);
CREATE INDEX IF NOT EXISTS routings_receipt ON routings(receipt_id, status);
CREATE INDEX IF NOT EXISTS routings_status ON routings(status);
CREATE TABLE IF NOT EXISTS routing_lines(id INTEGER PRIMARY KEY, routing_id INTEGER NOT NULL REFERENCES routings(id),
  purpose TEXT NOT NULL CHECK(purpose IN ('stock','expense','capital','profit','cash','bank')), partner_id INTEGER, category TEXT,
  amount INTEGER NOT NULL CHECK(amount>0), done_now INTEGER NOT NULL DEFAULT 0,
  state TEXT NOT NULL DEFAULT 'proposed' CHECK(state IN ('proposed','done','awaiting','transferred','void')),
  payout_id INTEGER UNIQUE, move_id INTEGER UNIQUE, done_at INTEGER);
CREATE INDEX IF NOT EXISTS routing_lines_r ON routing_lines(routing_id);
-- נאכף במסד: בקשה חדשה תמיד ממתינה; רק המנהל הראשי מאשר, דוחה או מבטל; החלטה סופית לא חוזרת אחורה; לא מוחקים
CREATE TRIGGER IF NOT EXISTS routings_insert_pending BEFORE INSERT ON routings WHEN NEW.status<>'pending' BEGIN SELECT RAISE(ABORT, 'ניתוב חדש נשמר תמיד כממתין לאישור'); END;
CREATE TRIGGER IF NOT EXISTS routings_owner_decides BEFORE UPDATE OF status ON routings
  WHEN NEW.status IN ('approved','rejected') AND NEW.status<>OLD.status AND NOT EXISTS (SELECT 1 FROM users WHERE id=NEW.decided_by AND role='owner')
  BEGIN SELECT RAISE(ABORT, 'רק המנהל הראשי מאשר או דוחה ניתוב כספים'); END;
CREATE TRIGGER IF NOT EXISTS routings_owner_reverses BEFORE UPDATE OF status ON routings
  WHEN NEW.status='reversed' AND OLD.status<>'reversed' AND NOT EXISTS (SELECT 1 FROM users WHERE id=NEW.reversed_by AND role='owner')
  BEGIN SELECT RAISE(ABORT, 'רק המנהל הראשי מבטל ניתוב שאושר'); END;
CREATE TRIGGER IF NOT EXISTS routings_final BEFORE UPDATE OF status ON routings
  WHEN NEW.status<>OLD.status AND (OLD.status IN ('rejected','cancelled','reversed') OR (OLD.status='approved' AND NEW.status<>'reversed') OR (OLD.status='pending' AND NEW.status='reversed'))
  BEGIN SELECT RAISE(ABORT, 'החלטה על ניתוב היא סופית. לתיקון יש לבצע תנועת תיקון מתועדת.'); END;
CREATE TRIGGER IF NOT EXISTS routings_locked BEFORE UPDATE OF receipt_id, src_acc, proposed_by, proposed_at, kind ON routings BEGIN SELECT RAISE(ABORT, 'פרטי ניתוב נעולים'); END;
CREATE TRIGGER IF NOT EXISTS routings_no_delete BEFORE DELETE ON routings BEGIN SELECT RAISE(ABORT, 'ניתוב לא נמחק'); END;
CREATE TRIGGER IF NOT EXISTS routing_lines_no_delete BEFORE DELETE ON routing_lines BEGIN SELECT RAISE(ABORT, 'שורת ניתוב לא נמחקת'); END;
CREATE TRIGGER IF NOT EXISTS routing_lines_insert BEFORE INSERT ON routing_lines
  WHEN NEW.state<>'proposed' OR (SELECT status FROM routings WHERE id=NEW.routing_id)<>'pending'
  BEGIN SELECT RAISE(ABORT, 'שורת ניתוב נוספת רק לבקשה ממתינה'); END;
-- אי אפשר לנתב יותר מהסכום שהתקבל בקבלה
CREATE TRIGGER IF NOT EXISTS routing_lines_cap BEFORE INSERT ON routing_lines
  WHEN (SELECT kind FROM routings WHERE id=NEW.routing_id)='route' AND (SELECT receipt_id FROM routings WHERE id=NEW.routing_id) IS NOT NULL
   AND (SELECT COALESCE(SUM(l.amount),0) FROM routing_lines l JOIN routings g ON g.id=l.routing_id
        WHERE g.receipt_id=(SELECT receipt_id FROM routings WHERE id=NEW.routing_id) AND g.kind='route' AND g.status IN ('pending','approved') AND l.state<>'void') + NEW.amount
       > (SELECT amount FROM receipts WHERE id=(SELECT receipt_id FROM routings WHERE id=NEW.routing_id))
  BEGIN SELECT RAISE(ABORT, 'אי אפשר לנתב יותר מהסכום שהתקבל'); END;
-- ביצוע בפועל רק אחרי אישור המנהל הראשי
CREATE TRIGGER IF NOT EXISTS routing_lines_exec BEFORE UPDATE OF state ON routing_lines
  WHEN NEW.state IN ('done','awaiting','transferred') AND NEW.state<>OLD.state AND (SELECT status FROM routings WHERE id=NEW.routing_id)<>'approved'
   AND NOT (NEW.state='transferred' AND OLD.state='awaiting')
  BEGIN SELECT RAISE(ABORT, 'שורת ניתוב מבוצעת רק אחרי אישור המנהל הראשי'); END;
CREATE TRIGGER IF NOT EXISTS routing_lines_amount BEFORE UPDATE OF amount, purpose, partner_id, category, routing_id ON routing_lines BEGIN SELECT RAISE(ABORT, 'שורת ניתוב נעולה. לשינוי נוצרת שורה חדשה.'); END;
`;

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

CREATE TABLE IF NOT EXISTS email_codes(id INTEGER PRIMARY KEY, user_id INTEGER, purpose TEXT NOT NULL, challenge_hash TEXT UNIQUE NOT NULL,
  code_hash TEXT, code2_hash TEXT, sent_to TEXT, sent_to2 TEXT, data TEXT, session_id TEXT, created_at INTEGER, code_at INTEGER, expires_at INTEGER,
  tries INTEGER NOT NULL DEFAULT 0, used_at INTEGER, ip TEXT, mail_status TEXT, mail_id TEXT, mail_error TEXT);
CREATE INDEX IF NOT EXISTS email_codes_user ON email_codes(user_id, purpose);
CREATE TABLE IF NOT EXISTS code_sends(user_id INTEGER, ip TEXT, at INTEGER);
CREATE INDEX IF NOT EXISTS code_sends_at ON code_sends(at);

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

-- ספקים, מיקומי מלאי ומעקב אחר מקור היחידות (לפי רכישה). המעקב נפרד מחישוב העלות הממוצעת ביומן.
CREATE TABLE IF NOT EXISTS suppliers(id INTEGER PRIMARY KEY, name TEXT NOT NULL, phone TEXT, note TEXT, created_at INTEGER, updated_at INTEGER);
CREATE TABLE IF NOT EXISTS locations(id INTEGER PRIMARY KEY, name TEXT, partner_id INTEGER UNIQUE REFERENCES partners(id), active INTEGER NOT NULL DEFAULT 1, created_at INTEGER);
-- פעולת מלאי אחת (קליטה, העברה, מכירה, החזרה, פחת, ספירה…) ותזוזות היחידות שלה לפי רכישת מקור
CREATE TABLE IF NOT EXISTS stock_ops(id INTEGER PRIMARY KEY, kind TEXT NOT NULL, product_id INTEGER NOT NULL, date TEXT NOT NULL, qty INTEGER NOT NULL,
  from_loc INTEGER, to_loc INTEGER, purchase_id INTEGER, sale_id INTEGER, ref_type TEXT, ref_id INTEGER, txn_id INTEGER, reverses INTEGER REFERENCES stock_ops(id),
  note TEXT, reason TEXT, voided_at INTEGER, created_by INTEGER, created_at INTEGER);
CREATE UNIQUE INDEX IF NOT EXISTS stock_ops_one_reversal ON stock_ops(reverses) WHERE reverses IS NOT NULL;
CREATE INDEX IF NOT EXISTS stock_ops_sale ON stock_ops(sale_id);
CREATE TRIGGER IF NOT EXISTS stock_ops_no_delete BEFORE DELETE ON stock_ops BEGIN SELECT RAISE(ABORT, 'רשומה נעולה למחיקה'); END;
CREATE TRIGGER IF NOT EXISTS stock_ops_no_edit BEFORE UPDATE OF kind, product_id, date, qty, from_loc, to_loc, purchase_id, sale_id, reverses ON stock_ops BEGIN SELECT RAISE(ABORT, 'רשומה נעולה לעריכה'); END;
CREATE TABLE IF NOT EXISTS stock_moves(id INTEGER PRIMARY KEY, op_id INTEGER NOT NULL REFERENCES stock_ops(id), product_id INTEGER NOT NULL, purchase_id INTEGER,
  from_loc INTEGER, to_loc INTEGER, qty INTEGER NOT NULL CHECK(qty>0));
CREATE INDEX IF NOT EXISTS stock_moves_lot ON stock_moves(purchase_id);
CREATE INDEX IF NOT EXISTS stock_moves_op ON stock_moves(op_id);
CREATE TABLE IF NOT EXISTS supplier_payments(id INTEGER PRIMARY KEY, supplier_id INTEGER NOT NULL, date TEXT NOT NULL, amount INTEGER NOT NULL, source TEXT NOT NULL,
  method TEXT, note TEXT, attachment INTEGER, txn_id INTEGER, voided_at INTEGER, void_reason TEXT, created_by INTEGER, created_at INTEGER);
CREATE TABLE IF NOT EXISTS supplier_allocs(id INTEGER PRIMARY KEY, payment_id INTEGER NOT NULL REFERENCES supplier_payments(id), purchase_id INTEGER NOT NULL, amount INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS supplier_returns(id INTEGER PRIMARY KEY, supplier_id INTEGER NOT NULL, purchase_id INTEGER NOT NULL, product_id INTEGER NOT NULL, date TEXT NOT NULL,
  qty INTEGER NOT NULL, credit INTEGER NOT NULL, value_out INTEGER NOT NULL, applied INTEGER NOT NULL, from_loc INTEGER, op_id INTEGER, txn_id INTEGER, reason TEXT,
  voided_at INTEGER, void_reason TEXT, created_by INTEGER, created_at INTEGER);

-- מצב ההתראות לכל משתמש: נקרא/לא נקרא ומחיקה מהמרכז שלו. ההתראה עצמה (היסטוריית הפעולות) לא נמחקת.
CREATE TABLE IF NOT EXISTS event_user(event_id INTEGER NOT NULL, user_id INTEGER NOT NULL, seen INTEGER, deleted_at INTEGER, PRIMARY KEY(event_id, user_id));
-- סל מחזור: רשומות שנמחקו (מחיקה רכה) עם הנתונים המקוריים. נתונים חשבונאיים לא נמחקים — רק מבוטלים בתנועה נגדית.
CREATE TABLE IF NOT EXISTS recycle_bin(id INTEGER PRIMARY KEY, entity TEXT NOT NULL, entity_id INTEGER NOT NULL, label TEXT, kind_label TEXT, data TEXT,
  reason TEXT, deleted_by INTEGER, deleted_name TEXT, deleted_at INTEGER NOT NULL, approved_name TEXT, restored_at INTEGER, restored_by INTEGER, restored_name TEXT, purged_at INTEGER);
CREATE INDEX IF NOT EXISTS recycle_bin_open ON recycle_bin(entity, entity_id);
-- אחוזי חלוקת רווח לפי תאריך תחילה (כל סגירה משתמשת באחוזים שבתוקף בתחילת התקופה שלה)
CREATE TABLE IF NOT EXISTS pct_history(id INTEGER PRIMARY KEY, from_date TEXT NOT NULL, pcts TEXT NOT NULL, reason TEXT, created_by INTEGER, created_name TEXT, created_at INTEGER);

CREATE TABLE IF NOT EXISTS idem(key TEXT PRIMARY KEY, user_id INTEGER, status INTEGER, body TEXT, at INTEGER);
CREATE TABLE IF NOT EXISTS backups(id INTEGER PRIMARY KEY, at INTEGER, file TEXT, size INTEGER, ok INTEGER, verify TEXT);
${lock('txns')}${lock('entries')}${lock('inv_moves')}${lock('audit')}${lock('closing_versions')}${lock('allocations')}${lock('stock_moves')}${lock('supplier_allocs')}
`;
