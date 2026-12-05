// חבילת העברה (למשל ל-Lovable): גיבוי מלא בפורמט yoman-app-backup + קבצים מצורפים + משתמשים + קישורי גובים
// + תבניות וואטסאפ + דוח התאמה. בלי סיסמאות, בלי טוקנים ובלי מפתחות API:
//   לא נכללים: users.pass_hash, sessions, ops, מנויי התראות (push_subs/cpush — מפתחות הצפנה של מכשירים),
//   kv של מפתחות (vapid, contracts_gas), ומשתני הסביבה (WA_TOKEN, ANTHROPIC_API_KEY ועוד — הם לא במסד בכלל).
// הטוקנים של קישורי הגובים (coll.html?k=...) כן נכללים — לבקשת בעל התוכנה, כדי שהקישורים שנשמרו בטלפונים ימשיכו לעבוד.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { db } from './db.js';
import { metrics, dbCols, dbFiles } from './reconcile.js';
import { cleanColl, r2, sum, num } from '../public/js/calc.js';

const SECRET_KV = new Set(['vapid', 'contracts_gas', 'testclock']);
const ROLE = { owner: 'בעלים', manager: 'מנהל', collector: 'גובה' };
const has = (t) => !!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(t);
const all = (t) => has(t) ? db.prepare(`SELECT * FROM ${t}`).all() : [];

export function buildBackup(DATA_DIR) {
  const collections = {};
  for (const x of db.prepare('SELECT col,id,data,version FROM docs WHERE deleted=0 ORDER BY col,id').all()) (collections[x.col] ||= []).push({ id: x.id, data: JSON.parse(x.data), version: x.version });
  const files = db.prepare('SELECT * FROM files ORDER BY id').all().map(f => {
    let base64 = '', missing = false;
    try { base64 = fs.readFileSync(path.join(DATA_DIR, f.path)).toString('base64'); } catch { missing = true; }
    return { id: f.id, sourceId: f.source_id || f.id, source: f.source, owner: (f.owner_col || '') + '/' + (f.owner_id || ''), field: f.field, name: f.name, mime: f.mime, size: f.size, sha256: f.sha256, path: f.path, missing, base64 };
  });
  const extra = {
    audit: all('audit'), cev: all('cev'), mev: all('mev'),
    wa_consent: all('wa_consent'), wa_templates: all('wa_templates'), wa_batches: all('wa_batches'), wa_messages: all('wa_messages'),
    import_runs: all('import_runs').map(x => ({ ...x, report: undefined, hasReport: !!x.report })),
    kv: all('kv').filter(x => !SECRET_KV.has(x.key)),
  };
  return { format: 'yoman-app-backup', formatVersion: 1, createdAt: new Date().toISOString(), purpose: 'migration', secretsExcluded: ['סיסמאות משתמשים', 'סשנים', 'מפתחות API ומשתני סביבה', 'מפתחות VAPID', 'סוד Apps Script לחוזים', 'מנויי התראות של מכשירים'], collections, files, extra };
}

export function buildUsers() {
  return db.prepare('SELECT id,username,name,role,collector_name,disabled,created_at FROM users ORDER BY role,name').all().map(u => ({
    id: u.id, name: u.name, username: u.username, email: '', role: u.role, roleHe: ROLE[u.role] || u.role,
    collector: u.collector_name || '', active: !u.disabled, createdAt: u.created_at ? new Date(u.created_at).toISOString() : '',
  }));
}

export function buildLinks(base) {
  const b = String(base || '').replace(/\/$/, '');
  return db.prepare("SELECT id,data FROM docs WHERE col='clinks' AND deleted=0").all().map(x => ({ id: x.id, d: JSON.parse(x.data) })).filter(x => x.d && x.d.c).map(({ id, d }) => ({
    collector: cleanColl(d.c), type: d.perm ? 'קבוע (הגבייה שלי)' : 'יומי', perm: !!d.perm, token: id,
    path: d.perm ? '/coll.html?k=' + id : '/coll.html#' + id, url: b ? b + (d.perm ? '/coll.html?k=' : '/coll.html#') + id : '',
    date: d.date || '', workId: d.work || '', active: !d.off, offAt: d.offAt ? new Date(d.offAt).toISOString() : '', offBy: d.offBy || '',
    createdAt: d.created ? new Date(d.created).toISOString() : '', createdBy: d.by || '',
  })).sort((a, b) => a.collector.localeCompare(b.collector, 'he') || (b.perm - a.perm) || String(b.date).localeCompare(String(a.date)));
}

export function buildTemplates() {
  const maps = (() => { try { return JSON.parse(db.prepare("SELECT value FROM kv WHERE key='wa_template_maps'").get()?.value || '{}'); } catch { return {}; } })();
  const HE = { first: 'שם פרטי', name: 'שם', amount: 'סכום', date: 'תאריך', time: 'שעה', details: 'פירוט', collector: 'גובה' };
  const meta = all('wa_templates').map(t => {
    let comps = []; try { comps = JSON.parse(t.components || '[]'); } catch { /* */ }
    const text = [t.body || '', ...comps.map(c => c && c.text || '')].join('\n');
    const vars = [...new Set([...text.matchAll(/\{\{\s*([\w]+)\s*\}\}/g)].map(m => m[1]))];
    const m = maps[t.name + ':' + t.language];
    return { name: t.name, language: t.language, status: t.status || '', category: t.category || '', body: t.body || '', variables: vars.map((v, i) => ({ placeholder: '{{' + v + '}}', field: m && m.order ? (m.order[i] || '') : '', fieldHe: m && m.order ? (HE[m.order[i]] || '') : '' })), components: comps, syncedAt: t.synced_at ? new Date(t.synced_at).toISOString() : '' };
  });
  const s = db.prepare("SELECT data FROM docs WHERE col='settings' AND id='wa' AND deleted=0").get();
  const priv = s ? (JSON.parse(s.data).tpl || null) : null;
  return { metaApproved: meta, approvedOnly: meta.filter(t => String(t.status).toUpperCase() === 'APPROVED'), variableMappings: maps, privateWaMeTemplates: priv,
    note: meta.length ? '' : 'אין במסד הזה תבניות שסונכרנו מ-Meta (הסנכרון קורה רק בשרת שיש בו חיבור לוואטסאפ). אפשר לראות אותן ב-WhatsApp Manager.' };
}

// דוח התאמה: אותן נוסחאות מ-calc.js על המסד, ושוב על הגיבוי שנוצר — כדי לוודא שהקובץ שלם
export function buildRecon(backup) {
  const cur = metrics(dbCols(), dbFiles());
  const cols = {}; for (const [c, xs] of Object.entries(backup.collections)) cols[c] = xs.filter(x => !(c === 'accounts' && x.data && x.data.kind === 'pmonth')).map(x => ({ id: x.id, d: x.data }));
  const fromFile = metrics(cols, backup.files.map(f => ({ sourceId: f.sourceId, name: f.name, sha256: f.sha256, size: f.size })));
  const diffs = [];
  for (const sec of ['counts', 'sums']) for (const k of Object.keys(cur[sec])) if (r2(+cur[sec][k] || 0) !== r2(+fromFile[sec][k] || 0)) diffs.push({ what: k, db: cur[sec][k], file: fromFile[sec][k] });
  const perCol = Object.fromEntries(Object.entries(backup.collections).map(([c, xs]) => [c, xs.length]));
  const kinds = {}; for (const x of backup.collections.accounts || []) { const k = x.data && x.data.kind || '?'; kinds[k] = (kinds[k] || 0) + 1; }
  const loans = (backup.collections.loans || []).map(x => ({ id: x.id, name: x.data.name, date: x.data.date, amount: num(x.data.amount) }));
  const extra = Object.fromEntries(Object.entries(backup.extra).map(([k, v]) => [k, Array.isArray(v) ? v.length : 0]));
  const bad = backup.files.filter(f => f.missing);
  return {
    createdAt: backup.createdAt, ok: diffs.length === 0 && !bad.length,
    records: { perCollection: perCol, accountsByKind: kinds, extraTables: extra, users: db.prepare('SELECT COUNT(*) n FROM users').get().n, files: backup.files.length, filesBytes: sum(backup.files.map(f => f.size || 0)), filesMissing: bad.map(f => f.name) },
    counts: cur.counts, sums: { ...cur.sums, 'סכום קרן ההלוואות שניתנו (לוח סילוקין)': sum(loans.map(l => l.amount)) },
    loans, chain: cur.chain, diffsDbVsFile: diffs,
  };
}

export function reconText(R) {
  const L = [];
  const fm = (v) => typeof v === 'number' ? v.toLocaleString('en-US', { maximumFractionDigits: 2 }) : String(v);
  L.push('דוח התאמה — יומן חשבון בוקר', 'נוצר: ' + R.createdAt, 'תוצאה: ' + (R.ok ? 'תקין — אין הפרשים בין המסד לקובץ הגיבוי' : 'יש הפרשים — ראו למטה'), '');
  L.push('== רשומות לפי סוג ==', ...Object.entries(R.records.perCollection).map(([k, v]) => `${k}: ${v}`));
  L.push('', '== חשבונות לפי סוג ==', ...Object.entries(R.records.accountsByKind).map(([k, v]) => `${k}: ${v}`));
  L.push('', '== טבלאות נוספות ==', ...Object.entries(R.records.extraTables).map(([k, v]) => `${k}: ${v}`), `משתמשים: ${R.records.users}`, `קבצים מצורפים: ${R.records.files} (${fm(R.records.filesBytes)} בתים)`);
  if (R.records.filesMissing.length) L.push('קבצים חסרים בדיסק: ' + R.records.filesMissing.join(', '));
  L.push('', '== ספירות (אותן נוסחאות כמו בתוכנה) ==', ...Object.entries(R.counts).map(([k, v]) => `${k}: ${fm(v)}`));
  L.push('', '== סכומים ==', ...Object.entries(R.sums).map(([k, v]) => `${k}: ${fm(v)} ₪`));
  L.push('', '== הלוואות ==', ...R.loans.map(l => `${l.date} · ${l.name} · ${fm(l.amount)} ₪`));
  L.push('', '== הפרשים מסד ↔ קובץ ==', ...(R.diffsDbVsFile.length ? R.diffsDbVsFile.map(d => `${d.what}: מסד ${fm(d.db)} / קובץ ${fm(d.file)}`) : ['אין']));
  return L.join('\n') + '\n';
}

// ---- CSV (עם BOM כדי שאקסל יציג עברית) ----
export function csv(rows, cols) {
  const q = (v) => { const s = v == null ? '' : String(v); return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
  return '﻿' + [cols.map(c => q(c[1])).join(','), ...rows.map(r => cols.map(c => q(r[c[0]])).join(','))].join('\r\n') + '\r\n';
}

// ---- ZIP פשוט (deflate), בלי תלות חיצונית ----
export function zip(entries) {
  const parts = [], cd = []; let off = 0;
  for (const { name, data } of entries) {
    const buf = Buffer.isBuffer(data) ? data : Buffer.from(data, 'utf8'); const nm = Buffer.from(name, 'utf8');
    const crc = zlib.crc32(buf) >>> 0, z = zlib.deflateRawSync(buf, { level: 9 }), useZ = z.length < buf.length, body = useZ ? z : buf;
    const h = Buffer.alloc(30); h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(20, 4); h.writeUInt16LE(0x0800, 6); h.writeUInt16LE(useZ ? 8 : 0, 8);
    h.writeUInt16LE(0, 10); h.writeUInt16LE(0x21, 12); h.writeUInt32LE(crc, 14); h.writeUInt32LE(body.length, 18); h.writeUInt32LE(buf.length, 22); h.writeUInt16LE(nm.length, 26); h.writeUInt16LE(0, 28);
    parts.push(h, nm, body);
    const c = Buffer.alloc(46); c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 4); c.writeUInt16LE(20, 6); c.writeUInt16LE(0x0800, 8); c.writeUInt16LE(useZ ? 8 : 0, 10);
    c.writeUInt16LE(0, 12); c.writeUInt16LE(0x21, 14); c.writeUInt32LE(crc, 16); c.writeUInt32LE(body.length, 20); c.writeUInt32LE(buf.length, 24); c.writeUInt16LE(nm.length, 28);
    c.writeUInt32LE(off, 42); cd.push(c, nm);
    off += 30 + nm.length + body.length;
  }
  const cdb = Buffer.concat(cd), e = Buffer.alloc(22);
  e.writeUInt32LE(0x06054b50, 0); e.writeUInt16LE(entries.length, 8); e.writeUInt16LE(entries.length, 10); e.writeUInt32LE(cdb.length, 12); e.writeUInt32LE(off, 16);
  return Buffer.concat([...parts, cdb, e]);
}

const safe = (s) => String(s || 'file').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').slice(0, 120);

export function buildPackage(DATA_DIR, base) {
  const backup = buildBackup(DATA_DIR), users = buildUsers(), links = buildLinks(base), tpl = buildTemplates(), R = buildRecon(backup);
  const day = backup.createdAt.slice(0, 10);
  const E = [];
  E.push({ name: 'README.txt', data: [
    'חבילת העברה — יומן חשבון בוקר (' + backup.createdAt + ')', '',
    `yoman-app-backup-${day}.json — גיבוי מלא (פורמט yoman-app-backup). הקבצים המצורפים בתוכו ב-base64, וגם בתיקייה attachments/.`,
    'users.csv / users.json — משתמשים: שם, שם משתמש, מייל (לא נשמר בתוכנה — ריק), תפקיד, גובה משויך. בלי סיסמאות.',
    'collector-links.csv / .json — קישורי גובים והטוקנים שלהם. קבוע: /coll.html?k=TOKEN · יומי: /coll.html#TOKEN.',
    '   חשוב: הטוקן הוא כמו מפתח — מי שמחזיק את הקישור רואה ומסמן את הגבייה של הגובה. לשמור בסוד.',
    'whatsapp-templates.json — תבניות וואטסאפ: שם, שפה, סטטוס ומשתנים. בלי טוקנים.',
    'reconciliation.txt / .json — דוח התאמה: מספר רשומות בכל סוג, סכומי קרן ויתרות, ובדיקה שהגיבוי זהה למסד.', '',
    'לא נכללו: סיסמאות, סשנים, מפתחות API (וואטסאפ, AI), מפתחות התראות, סוד Apps Script.',
  ].join('\n') + '\n' });
  E.push({ name: `yoman-app-backup-${day}.json`, data: JSON.stringify(backup) });
  for (const f of backup.files) if (!f.missing) E.push({ name: `attachments/${safe(f.owner.replace('/', '_'))}__${safe(f.field)}__${safe(f.name || f.id)}`, data: Buffer.from(f.base64, 'base64') });
  E.push({ name: 'users.json', data: JSON.stringify(users, null, 2) });
  E.push({ name: 'users.csv', data: csv(users, [['name', 'שם'], ['username', 'שם משתמש'], ['email', 'מייל'], ['roleHe', 'תפקיד'], ['role', 'role'], ['collector', 'גובה משויך'], ['active', 'פעיל']]) });
  E.push({ name: 'collector-links.json', data: JSON.stringify(links, null, 2) });
  E.push({ name: 'collector-links.csv', data: csv(links, [['collector', 'גובה'], ['type', 'סוג'], ['token', 'טוקן'], ['path', 'נתיב'], ['url', 'קישור מלא'], ['date', 'תאריך (יומי)'], ['active', 'פעיל'], ['createdAt', 'נוצר']]) });
  E.push({ name: 'whatsapp-templates.json', data: JSON.stringify(tpl, null, 2) });
  E.push({ name: 'reconciliation.json', data: JSON.stringify(R, null, 2) });
  E.push({ name: 'reconciliation.txt', data: reconText(R) });
  return { zip: zip(E), name: `yoman-migration-${day}.zip`, recon: R, counts: { users: users.length, links: links.length, templates: tpl.metaApproved.length, files: backup.files.length } };
}
