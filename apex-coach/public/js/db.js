// שמירה: קודם במכשיר (IndexedDB), ומשם לחשבון.
// יעד הסנכרון: מסד הנתונים של החשבון (כשהאפליקציה פתוחה ב-Claude) — ואם אין, השרת של האפליקציה (/api).
// כל רשומה עם מזהה קבוע → סנכרון חוזר לא יוצר כפילויות.
import { uid } from './engine/util.js';

const DB_NAME = 'apex-coach'; const VER = 2; // גרסה 2 מוסיפה שיחות וגיבויים, בלי לגעת בנתונים קיימים
const STORES = { kv: 'key', sessions: 'id', sets: 'id', body: 'id', outbox: 'k', chats: 'id', backups: 'id' };
export const KIND_STORE = { kv: 'kv', session: 'sessions', set: 'sets', body: 'body', chat: 'chats' };
const DATA_STORES = ['kv', 'sessions', 'sets', 'body', 'chats'];
let dbp = null;

function req(r) { return new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); }); }
export function open() {
  if (dbp) return dbp;
  dbp = new Promise((res, rej) => {
    const r = indexedDB.open(DB_NAME, VER);
    r.onupgradeneeded = () => {
      const d = r.result;
      for (const [n, k] of Object.entries(STORES)) if (!d.objectStoreNames.contains(n)) { const s = d.createObjectStore(n, { keyPath: k }); if (n === 'sets') s.createIndex('session', 'sessionId'); }
    };
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
    r.onblocked = () => rej(new Error('blocked'));
  });
  dbp.catch(() => { dbp = null; });
  return dbp;
}
async function tx(stores, mode, fn) {
  const d = await open(); const t = d.transaction(stores, mode); const out = fn(t);
  await new Promise((res, rej) => { t.oncomplete = res; t.onerror = () => rej(t.error); t.onabort = () => rej(t.error); });
  return out;
}
export async function all(store) { const d = await open(); return req(d.transaction(store).objectStore(store).getAll()); }
export async function get(store, key) { const d = await open(); return req(d.transaction(store).objectStore(store).get(key)); }
export async function kvGet(key, dflt = null) { const r = await get('kv', key); return r ? r.value : dflt; }
const keyOf = (kind, r) => (kind === 'kv' ? r.key : r.id);

// שמירה אטומית: הרשומה + רשומת תור הסנכרון באותה טרנזקציה
export async function save(kind, rec) {
  const store = KIND_STORE[kind]; const now = Date.now();
  const r = { ...rec, _u: now };
  await tx([store, 'outbox'], 'readwrite', (t) => {
    t.objectStore(store).put(r);
    t.objectStore('outbox').put({ k: `${kind}:${keyOf(kind, r)}`, kind, id: keyOf(kind, r), data: r, u: now });
  });
  kick();
  return r;
}
export const kvSet = (key, value) => save('kv', { key, value });
export async function remove(kind, rec) { return save(kind, { ...rec, _del: true }); } // מחיקה רכה, כדי שתסונכרן
export async function pendingCount() { const d = await open(); return req(d.transaction('outbox').objectStore('outbox').count()); }

// ---------- גיבוי לפני כל שינוי בנתונים ----------
export async function snapshot() { const out = {}; for (const s of DATA_STORES) out[s] = await all(s); return out; }
export async function backupLocal(reason) {
  const data = await snapshot();
  const count = DATA_STORES.reduce((n, s) => n + data[s].length, 0);
  if (!count) return null;
  const rec = { id: Date.now(), reason, count, data };
  await tx(['backups'], 'readwrite', (t) => t.objectStore('backups').put(rec));
  const list = (await all('backups')).sort((a, b) => b.id - a.id);
  if (list.length > 5) await tx(['backups'], 'readwrite', (t) => list.slice(5).forEach((b) => t.objectStore('backups').delete(b.id)));
  return rec;
}
export async function listBackups() { return (await all('backups')).sort((a, b) => b.id - a.id).map((b) => ({ id: b.id, reason: b.reason, count: b.count })); }

// ---------- מצב סנכרון ----------
let syncing = false; const listeners = []; let lastState = { pending: 0, online: navigator.onLine, lastSync: null, error: null, target: null };
export function onSync(fn) { listeners.push(fn); fn(lastState); }
function emit(p) { lastState = { ...lastState, ...p }; listeners.forEach((f) => f(lastState)); }

// ---------- חשבון ב-Claude (מסד הנתונים של הדף, תת־עץ פרטי למשתמש) ----------
let cloud = null; // { col, uid }
const withTimeout = (p, ms, code = 'timeout') => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej({ code, message: code }), ms))]);
export function cloudReady() { return !!cloud; }
// ממתין לזיהוי המשתמש. מחזיר 'ok' | 'none' (אין חשבון זמין בתצוגה הזו)
export async function connectCloud() {
  if (cloud) return 'ok';
  const c = window.claude; if (!c || typeof c.use !== 'function') return 'none';
  const [d, u] = await Promise.all([c.use('db'), c.use('user')]);
  if (!d || !u) return 'none';
  const id = await u.id(); if (!id) return 'none';
  cloud = { col: d.collection('data/users/' + id), uid: id };
  emit({ target: 'account' });
  return 'ok';
}
const docIdFor = (kind, id) => `${kind}~${String(id).replace(/[^A-Za-z0-9_\-.~:@+]/g, '_')}`;
// קריאת כל הנתונים מהחשבון. זורק {code} בכשל זמני
export async function cloudPull() {
  const snap = await withTimeout(cloud.col.get(), 20000);
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
}
// מיזוג: הגרסה החדשה יותר גוברת. רשומות שקיימות רק במכשיר (או חדשות יותר בו) נכנסות לתור — כך הן משוחזרות לחשבון.
export async function mergeCloud(docs) {
  const remote = new Map(); // kind:id → record
  for (const d of docs) {
    if (d.kind === 'sets' && d.sets) for (const s of Object.values(d.sets)) remote.set(`set:${s.id}`, { kind: 'set', rec: s });
    else if (d.kind && d.data && KIND_STORE[d.kind]) remote.set(`${d.kind}:${keyOf(d.kind, d.data)}`, { kind: d.kind, rec: d.data });
  }
  const local = new Map();
  for (const [kind, store] of Object.entries(KIND_STORE)) for (const r of await all(store)) { if (kind === 'kv' && ['account', 'lastPull'].includes(r.key)) continue; local.set(`${kind}:${keyOf(kind, r)}`, { kind, rec: r }); }
  let imported = 0, uploaded = 0; const now = Date.now();
  await tx([...Object.values(KIND_STORE), 'outbox'], 'readwrite', (t) => {
    for (const [k, { kind, rec }] of remote) {
      const l = local.get(k);
      if (!l || (l.rec._u || 0) < (rec._u || 0)) { t.objectStore(KIND_STORE[kind]).put(rec); imported++; }
    }
    for (const [k, { kind, rec }] of local) {
      const r = remote.get(k);
      if (!r || (r.rec._u || 0) < (rec._u || 0)) { t.objectStore('outbox').put({ k, kind, id: keyOf(kind, rec), data: rec, u: rec._u || now }); uploaded++; }
    }
  });
  return { imported, uploaded, remoteCount: remote.size };
}
async function flushCloud(ops) {
  // סטים נשמרים במסמך אחד לכל אימון (מפה לפי מזהה סט) — שמירה חוזרת מחליפה, לא מכפילה
  const setSessions = new Set(ops.filter((o) => o.kind === 'set').map((o) => o.data.sessionId));
  for (const sid of setSessions) {
    const d = await open(); const rows = await req(d.transaction('sets').objectStore('sets').index('session').getAll(sid));
    await cloud.col.doc(docIdFor('sets', sid)).set({ kind: 'sets', sessionId: sid, _u: Date.now(), sets: Object.fromEntries(rows.map((s) => [s.id, s])) });
  }
  for (const o of ops) if (o.kind !== 'set') await cloud.col.doc(docIdFor(o.kind, o.id)).set({ kind: o.kind, data: o.data, _u: o.data._u || o.u });
}
export async function cloudBackup(snap) {
  if (!cloud) return false;
  const body = JSON.stringify(snap); if (body.length > 240000) return false;
  await cloud.col.doc('backup~' + Date.now()).set({ kind: 'backup', at: Date.now(), json: body });
  return true;
}

// ---------- שרת האפליקציה (כשהיא מותקנת בשרת משלה) ----------
export async function account() {
  let a = await kvGetRaw('account');
  if (!a) { a = { userId: uid('u_'), token: uid('t_') + uid(), registered: false, createdAt: Date.now() }; await putRaw('kv', { key: 'account', value: a }); }
  return a;
}
async function kvGetRaw(key) { const r = await get('kv', key); return r ? r.value : null; }
async function putRaw(store, rec) { await tx([store], 'readwrite', (t) => t.objectStore(store).put(rec)); }
async function api(path, opt = {}) {
  const a = await account();
  const r = await fetch(path, { ...opt, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${a.userId}.${a.token}`, ...(opt.headers || {}) } });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json();
}
export async function ensureRegistered() {
  const a = await account(); if (a.registered) return a;
  await api('/api/register', { method: 'POST', body: JSON.stringify({ userId: a.userId, token: a.token }) });
  a.registered = true; await putRaw('kv', { key: 'account', value: a }); return a;
}
export async function serverCoach(body) {
  const a = await ensureRegistered(); void a;
  return api('/api/coach', { method: 'POST', body: JSON.stringify(body) });
}

let timer = null;
export function kick(delay = 300) { clearTimeout(timer); timer = setTimeout(syncNow, delay); }
export async function syncNow() {
  if (syncing) return; syncing = true;
  try {
    emit({ pending: await pendingCount(), online: navigator.onLine });
    if (!navigator.onLine) return;
    const d = await open();
    const ops = await req(d.transaction('outbox').objectStore('outbox').getAll());
    if (!ops.length) { emit({ lastSync: Date.now(), error: null }); return; }
    const ack = async (batch) => tx(['outbox'], 'readwrite', (t) => { for (const o of batch) { const s = t.objectStore('outbox'); const g = s.get(o.k); g.onsuccess = () => { if (g.result && g.result.u === o.u) s.delete(o.k); }; } });
    if (cloud) {
      for (let i = 0; i < ops.length; i += 50) { const batch = ops.slice(i, i + 50); await flushCloud(batch); await ack(batch); }
    } else {
      await ensureRegistered();
      for (let i = 0; i < ops.length; i += 100) {
        const batch = ops.slice(i, i + 100);
        const res = await api('/api/sync', { method: 'POST', body: JSON.stringify({ ops: batch.map((o) => ({ kind: o.kind, id: o.id, data: o.data, u: o.u })) }) });
        const acked = new Set(res.acked || []);
        await ack(batch.filter((o) => acked.has(`${o.kind}:${o.id}`)));
      }
    }
    emit({ pending: await pendingCount(), lastSync: Date.now(), error: null });
  } catch (e) {
    emit({ error: String((e && (e.code || e.message)) || e), noServer: !cloud && e instanceof TypeError && navigator.onLine, pending: await pendingCount().catch(() => 0) });
  } finally { syncing = false; }
}
window.addEventListener('online', () => { emit({ online: true }); kick(50); });
window.addEventListener('offline', () => emit({ online: false }));
setInterval(() => kick(0), 30000);

// משיכה מהשרת של האפליקציה (מכשיר חדש / שחזור) — הגרסה החדשה יותר גוברת
export async function pull() {
  if (!navigator.onLine || cloud) return 0;
  await ensureRegistered();
  const since = (await kvGetRaw('lastPull')) || 0;
  const res = await api(`/api/pull?since=${since}`);
  let n = 0;
  await tx(Object.values(KIND_STORE), 'readwrite', (t) => {
    for (const doc of res.docs || []) {
      const store = KIND_STORE[doc.kind]; if (!store) continue;
      const s = t.objectStore(store); const key = keyOf(doc.kind, doc.data);
      if (doc.kind === 'kv' && doc.data.key === 'account') continue;
      const g = s.get(key); g.onsuccess = () => { if (!g.result || (g.result._u || 0) < (doc.data._u || 0)) { s.put(doc.data); n++; } };
    }
  });
  await putRaw('kv', { key: 'lastPull', value: res.now || Date.now() });
  return n;
}

export async function exportAll() {
  const out = {}; for (const s of DATA_STORES) out[s] = (await all(s)).filter((r) => !r._del && r.key !== 'account');
  return out;
}
export async function deleteEverything() {
  if (cloud) { const docs = await cloud.col.get(); for (const d of docs.docs) await cloud.col.doc(d.id).delete(); }
  else { try { await api('/api/account', { method: 'DELETE' }); } catch (e) { if (navigator.onLine) throw e; } }
  const d = await open(); d.close(); dbp = null;
  await new Promise((res) => { const r = indexedDB.deleteDatabase(DB_NAME); r.onsuccess = r.onerror = r.onblocked = () => res(); });
}
