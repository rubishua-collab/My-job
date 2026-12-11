// "שרת" בתוך הדף לגרסה שנפתחת בתוך Claude: הנתונים הם תמונת מצב מהבדיקה האחרונה,
// וההתקדמות שלי נשמרת במסד הנתונים של Claude (או במכשיר, אם הוא לא זמין).
window.GTA6_STANDALONE = true;
const SNAP = JSON.parse(document.getElementById('gta6-snapshot').textContent);
const KEY = 'gta6.standalone.me';
const empty = () => ({ state: {}, marks: [], pins: [] });
let me = (() => { try { return JSON.parse(localStorage.getItem(KEY)) || empty(); } catch { return empty(); } })();
let ready, dbRef = null, saving = null, dirty = false;

ready = (async () => {
  try {
    const db = await Promise.race([window.claude?.use?.('db'), new Promise((r) => setTimeout(() => r(null), 8000))]);
    const user = db && await window.claude.use('user');
    const id = user && await user.id();
    if (!db || !id) return;
    dbRef = db.doc(`data/users/${id}/me/progress`);
    const snap = await dbRef.get();
    if (snap.exists && !snap.metadata?.fromCache) me = { ...empty(), ...JSON.parse(snap.data().json || '{}') };
    else if (snap.exists) me = { ...empty(), ...JSON.parse(snap.data().json || '{}') };
  } catch { dbRef = null; }
})();

function persist() {
  try { localStorage.setItem(KEY, JSON.stringify(me)); } catch { /* */ }
  if (!dbRef) return;
  dirty = true;
  if (saving) return;
  saving = (async () => {
    while (dirty) { dirty = false; try { await dbRef.set({ json: JSON.stringify(me) }); } catch { /* נשמר לפחות במכשיר */ } }
    saving = null;
  })();
}

const res = (status, obj) => new Response(JSON.stringify(obj), { status, headers: { 'content-type': 'application/json' } });
const realFetch = window.fetch.bind(window);
window.fetch = async (input, opts = {}) => {
  const url = new URL(typeof input === 'string' ? input : input.url, location.href);
  if (!url.pathname.startsWith('/api/')) return realFetch(input, opts);
  const p = url.pathname, m = (opts.method || 'GET').toUpperCase();
  const body = opts.body ? JSON.parse(opts.body) : {};
  if (p === '/api/data') return res(200, { ...SNAP, serverTime: SNAP.serverTime });
  await ready;
  if (p === '/api/me' && m === 'GET') return res(200, me);
  if (p === '/api/me' && m === 'PUT') { me.state = body.state || {}; persist(); return res(200, { ok: true }); }
  if (p === '/api/marks') {
    me.marks = me.marks.filter((x) => !(x.entity_id === body.entity_id && x.kind === body.kind));
    if (body.on) me.marks.push({ entity_id: body.entity_id, kind: body.kind, at: new Date().toISOString() });
    persist(); return res(200, { ok: true });
  }
  if (p === '/api/pins' && m === 'POST') { const id = Date.now(); me.pins.push({ id, x: body.x, y: body.y, note: body.note || '', created_at: new Date().toISOString() }); persist(); return res(200, { id }); }
  const pin = p.match(/^\/api\/pins\/(\d+)$/);
  if (pin && m === 'DELETE') { me.pins = me.pins.filter((x) => x.id !== +pin[1]); persist(); return res(200, { ok: true }); }
  return res(400, { error: 'בגרסה שנפתחת בתוך Claude אין שרת — בקש ממני בשיחה לבדוק עדכונים או לחבר אתר' });
};
