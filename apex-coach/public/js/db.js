// שמירה מקומית (IndexedDB) קודם כול, ותור סנכרון לשרת. כל רשומה עם מזהה קבוע → סנכרון חוזר לא יוצר כפילויות.
import { uid } from './engine/util.js';

const DB_NAME = 'apex-coach'; const VER = 1;
const STORES = { kv: 'key', sessions: 'id', sets: 'id', body: 'id', outbox: 'k' };
const KIND_STORE = { kv: 'kv', session: 'sessions', set: 'sets', body: 'body' };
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
  });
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

// שמירה אטומית: הרשומה + רשומת תור הסנכרון באותה טרנזקציה
export async function save(kind, rec) {
  const store = KIND_STORE[kind]; const now = Date.now();
  const r = { ...rec, _u: now };
  await tx([store, 'outbox'], 'readwrite', (t) => {
    t.objectStore(store).put(r);
    const id = kind === 'kv' ? r.key : r.id;
    t.objectStore('outbox').put({ k: `${kind}:${id}`, kind, id, data: r, u: now });
  });
  kick();
  return r;
}
export const kvSet = (key, value) => save('kv', { key, value });
export async function remove(kind, rec) { return save(kind, { ...rec, _del: true }); } // מחיקה רכה, כדי שתסונכרן

export async function setsOf(sessionId) {
  const d = await open(); const rows = await req(d.transaction('sets').objectStore('sets').index('session').getAll(sessionId));
  return rows.filter((s) => !s._del).sort((a, b) => a.ts - b.ts);
}
export async function pendingCount() { const d = await open(); return req(d.transaction('outbox').objectStore('outbox').count()); }

// ---------- חשבון וסנכרון ----------
let syncing = false; let listeners = []; let lastState = { pending: 0, online: navigator.onLine, lastSync: null, error: null };
export function onSync(fn) { listeners.push(fn); fn(lastState); }
function emit(p) { lastState = { ...lastState, ...p }; listeners.forEach((f) => f(lastState)); }

export async function account() {
  let a = await kvGetRaw('account');
  if (!a) { a = { userId: uid('u_'), token: uid('t_') + uid(), registered: false, createdAt: Date.now() }; await putRaw('kv', { key: 'account', value: a }); }
  return a;
}
// החשבון עצמו לא נכנס לתור הסנכרון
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

let timer = null;
export function kick(delay = 300) { clearTimeout(timer); timer = setTimeout(syncNow, delay); }
export async function syncNow() {
  if (syncing) return; syncing = true;
  try {
    emit({ pending: await pendingCount(), online: navigator.onLine });
    if (!navigator.onLine) return;
    await ensureRegistered();
    const d = await open();
    const ops = await req(d.transaction('outbox').objectStore('outbox').getAll());
    for (let i = 0; i < ops.length; i += 100) {
      const batch = ops.slice(i, i + 100);
      const res = await api('/api/sync', { method: 'POST', body: JSON.stringify({ ops: batch.map((o) => ({ kind: o.kind, id: o.id, data: o.data, u: o.u })) }) });
      const acked = new Set(res.acked || []);
      // מוחקים מהתור רק אם לא נכתבה גרסה חדשה בינתיים
      await tx(['outbox'], 'readwrite', (t) => { for (const o of batch) if (acked.has(`${o.kind}:${o.id}`)) { const s = t.objectStore('outbox'); const g = s.get(o.k); g.onsuccess = () => { if (g.result && g.result.u === o.u) s.delete(o.k); }; } });
    }
    emit({ pending: await pendingCount(), lastSync: Date.now(), error: null });
  } catch (e) {
    // אין שרת (למשל תצוגה מקדימה סטטית): הנתונים נשמרים במכשיר בלבד
    emit({ error: String(e.message || e), noServer: e instanceof TypeError && navigator.onLine, pending: await pendingCount().catch(() => 0) });
  } finally { syncing = false; }
}
window.addEventListener('online', () => { emit({ online: true }); kick(50); });
window.addEventListener('offline', () => emit({ online: false }));
setInterval(() => kick(0), 30000);

// משיכת נתונים מהשרת (מכשיר חדש / שחזור) — הגרסה החדשה יותר גוברת
export async function pull() {
  if (!navigator.onLine) return 0;
  const a = await ensureRegistered();
  const since = (await kvGetRaw('lastPull')) || 0;
  const res = await api(`/api/pull?since=${since}`);
  let n = 0;
  await tx(Object.values(KIND_STORE), 'readwrite', (t) => {
    for (const doc of res.docs || []) {
      const store = KIND_STORE[doc.kind]; if (!store) continue;
      const s = t.objectStore(store); const key = doc.kind === 'kv' ? doc.data.key : doc.data.id;
      if (doc.kind === 'kv' && doc.data.key === 'account') continue;
      const g = s.get(key); g.onsuccess = () => { if (!g.result || (g.result._u || 0) < (doc.data._u || 0)) { s.put(doc.data); n++; } };
    }
  });
  await putRaw('kv', { key: 'lastPull', value: res.now || Date.now() });
  void a; return n;
}

export async function exportAll() {
  const out = {}; for (const s of ['kv', 'sessions', 'sets', 'body']) out[s] = (await all(s)).filter((r) => !r._del && r.key !== 'account');
  return out;
}
export async function deleteEverything() {
  try { await api('/api/account', { method: 'DELETE' }); } catch (e) { if (navigator.onLine) throw e; }
  const d = await open(); d.close(); dbp = null;
  await new Promise((res) => { const r = indexedDB.deleteDatabase(DB_NAME); r.onsuccess = r.onerror = r.onblocked = () => res(); });
}
