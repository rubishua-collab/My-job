// מצב האפליקציה: נתונים מהשרת, ההתקדמות שלי, סימונים וסיכות. נשמר בשרת וגם במכשיר (לשימוש בלי קליטה).
import { marksIndex, has, byId, moneyOfPlace } from './shared/logic.js';

const LS = (k, v) => { try { if (v === undefined) return JSON.parse(localStorage.getItem(k)); localStorage.setItem(k, JSON.stringify(v)); } catch { return null; } };
let dev = LS('gta6.device');
if (!dev) { dev = 'd' + crypto.getRandomValues(new Uint32Array(4)).join('').slice(0, 30); LS('gta6.device', dev); }

export const S = {
  data: LS('gta6.data') || null,
  me: LS('gta6.me') || { state: {}, marks: [], pins: [] },
  marks: new Map(),
  offline: false,
  listeners: new Set(),
};
S.marks = marksIndex(S.me.marks);
export const st = () => S.me.state;
export const emit = () => { for (const f of S.listeners) f(); };

async function api(path, opts = {}) {
  const res = await fetch(path, { ...opts, headers: { 'content-type': 'application/json', 'x-device': dev, 'x-access': LS('gta6.access') || '', ...(opts.headers || {}) } });
  const j = await res.json().catch(() => ({}));
  if (res.status === 401) { const code = prompt('קוד גישה לאפליקציה:'); if (code) { LS('gta6.access', code); return api(path, opts); } }
  if (!res.ok) throw new Error(j.error || `שגיאה ${res.status}`);
  return j;
}
export { api };

export async function load(opts = {}) {
  try {
    const [data, me] = await Promise.all([api('/api/data'), api('/api/me')]);
    const sig = (d) => JSON.stringify({ ...d, serverTime: 0 });
    const same = S.data && sig(S.data) === sig(data) && !S.offline && S.loaded;
    S.data = data; S.offline = false; S.loaded = true;
    // שינויים שנעשו בלי קליטה עדיין ממתינים בתור
    const pending = LS('gta6.queue') || [];
    S.me = { ...me, state: Object.keys(me.state || {}).length ? me.state : (S.me.state || {}) };
    S.marks = marksIndex(S.me.marks);
    for (const q of pending) applyLocal(q);
    LS('gta6.data', data); persistMe();
    flush();
    if (same && !opts.force) return;
  } catch (e) {
    S.offline = true;
    if (!S.data) throw e;
  }
  emit();
}
const persistMe = () => LS('gta6.me', { ...S.me, marks: [...S.marks].flatMap(([id, set]) => [...set].map((kind) => ({ entity_id: id, kind }))) });

function applyLocal({ entity_id, kind, on }) {
  if (!S.marks.has(entity_id)) S.marks.set(entity_id, new Set());
  if (on) S.marks.get(entity_id).add(kind); else S.marks.get(entity_id).delete(kind);
}
async function flush() {
  const q = LS('gta6.queue') || [];
  while (q.length) {
    try { await api('/api/marks', { method: 'POST', body: JSON.stringify(q[0]) }); q.shift(); LS('gta6.queue', q); }
    catch { break; }
  }
}
export async function setMark(entity_id, kind, on) {
  const ops = [{ entity_id, kind, on }];
  // ״נאסף״ במקום מסמן גם את פרס הכסף החד־פעמי שקשור אליו (וההפך כשמבטלים)
  if (kind === 'collected' && entity_id.startsWith('place:') && !entity_id.includes('#')) {
    const pl = byId(S.data, entity_id);
    if (pl) for (const mo of moneyOfPlace(S.data, pl)) if (mo.one_time) ops.push({ entity_id: mo.id, kind: 'collected', on });
  }
  if (kind === 'collected' && entity_id.startsWith('money:')) {
    // נאסף ממסך הכסף → המקום במפה מתעדכן דרך placeOfMoney (ראו moneyCollected)
  }
  const q = LS('gta6.queue') || [];
  for (const op of ops) { applyLocal(op); q.push(op); }
  LS('gta6.queue', q); persistMe(); emit();
  await flush();
}
export const toggleMark = (id, kind) => setMark(id, kind, !has(S.marks, id, kind));
export const isMarked = (id, kind) => has(S.marks, id, kind);

let saveT;
export function saveState(patch) {
  S.me.state = { ...S.me.state, ...patch };
  persistMe(); emit();
  clearTimeout(saveT);
  saveT = setTimeout(() => api('/api/me', { method: 'PUT', body: JSON.stringify({ state: S.me.state }) }).catch(() => {}), 300);
}
export async function addPin(x, y, note) {
  const { id } = await api('/api/pins', { method: 'POST', body: JSON.stringify({ x, y, note }) });
  S.me.pins.push({ id, x, y, note, created_at: new Date().toISOString() }); persistMe(); emit();
}
export async function delPin(id) {
  await api(`/api/pins/${id}`, { method: 'DELETE' });
  S.me.pins = S.me.pins.filter((p) => p.id !== id); persistMe(); emit();
}
export const platform = () => st().platform || 'PS5';
