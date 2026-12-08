// עזרים לדפדפן: קריאות לשרת (עם מפתח חד-פעמי ואימות חוזר), עיצוב סכומים ותאריכים לפי ישראל, חלונות והודעות.
export const S = { me: null, partners: [], settings: {}, meta: { methods: [], categories: [] }, unseen: 0 };

// ---------- תבניות HTML בטוחות ----------
const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ESC[c]);
class Raw { constructor(s) { this.s = s; } toString() { return this.s; } }
export const raw = (s) => new Raw(s);
const val = (v) => v instanceof Raw ? v.s : Array.isArray(v) ? v.map(val).join('') : v === null || v === undefined || v === false ? '' : esc(v);
export const h = (str, ...vals) => raw(str.reduce((a, s, i) => a + s + (i < vals.length ? val(vals[i]) : ''), ''));
export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

// ---------- עיצוב ----------
const nf = new Intl.NumberFormat('he-IL', { maximumFractionDigits: 2 });
export const ils = (ag) => raw(`<span class="num">${(ag < 0 ? '-' : '') + nf.format(Math.abs(ag || 0) / 100)}&nbsp;₪</span>`);
export const ilsT = (ag) => '\u2066' + (ag < 0 ? '-' : '') + nf.format(Math.abs(ag || 0) / 100) + ' ₪\u2069';
export const range = (a, b) => raw(`<span class="num">${a.split('-').reverse().join('.')} – ${b.split('-').reverse().join('.')}</span>`);
export const n = (x) => raw(`<span class="num">${nf.format(x || 0)}</span>`);
export const dmy = (d) => (d ? d.split('-').reverse().join('.') : '');
const TZ = 'Asia/Jerusalem';
export const todayIL = () => new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
export const dt = (t) => t ? new Date(t).toLocaleString('he-IL', { timeZone: TZ, day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }) : '';
export const addDays = (d, k) => { const x = new Date(d + 'T12:00:00Z'); x.setUTCDate(x.getUTCDate() + k); return x.toISOString().slice(0, 10); };
export const addMonths = (d, k) => { const [y, m, dd] = d.split('-').map(Number); const t = new Date(Date.UTC(y, m - 1 + k, 1, 12)); const last = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 0, 12)).getUTCDate(); t.setUTCDate(Math.min(dd, last)); return t.toISOString().slice(0, 10); };
export const daysBetween = (a, b) => Math.round((Date.parse(b + 'T12:00:00Z') - Date.parse(a + 'T12:00:00Z')) / 864e5);
export const toAg = (v) => Math.round(Number(String(v ?? '').replace(/[₪,\s]/g, '') || 0) * 100);
export const pname = (id) => S.partners.find(p => p.id === Number(id))?.name || '';
export const DAYS = ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שבת'];
export const STATUS = { paid: 'שולם', overdue: 'בפיגור', planned: 'מתוכנן' };

// ---------- קריאות לשרת ----------
export class ApiError extends Error { constructor(status, data) { super(data.error || 'שגיאה'); this.status = status; this.data = data; } }
// שינוי של שותף בפיקוח לא נכנס לחשבון: נשמר כבקשה לאישור. האות הזה עוצר את המשך הטופס בשקט.
export class PendingSignal extends Error { constructor(data) { super(''); this.pending = data; } }
export const supervised = () => !!S.me && !S.me.isOwner && !!S.me.canWrite;
function pendingNotice(d) {
  const who = d.owner || S.me?.ownerName || 'המנהל הראשי';
  const s = sheet(d.draft ? 'נשמר בטיוטה' : `נשלח ל${who} לאישור`, h`
    <div class="${d.draft ? 'note-box' : 'ok-box'}">${d.draft ? 'השורה נוספה לטיוטה. אפשר להמשיך להוסיף שורות ולשלוח הכול יחד.' : `הבקשה ממתינה לאישור של ${who}. היתרות והקופה יתעדכנו רק אחרי האישור.`}</div>
    ${d.summary ? h`<p>${d.summary}</p>` : ''}
    <div class="row" style="gap:8px"><a class="btn grow" href="#/requests/${d.requestId}">${d.draft ? 'לטיוטה' : 'לבקשה'}</a><button class="btn sec grow" id="pc">סגירה</button></div>`);
  $('#pc', s.el).onclick = () => s.close(true);
  $('a', s.el).onclick = () => s.close(true);
}
export async function api(method, url, body, opts = {}) {
  const headers = { 'X-Req': '1' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (opts.idem) headers['Idempotency-Key'] = opts.idem;
  if (S.draftNext && method !== 'GET') headers['X-Request-Mode'] = 'draft';
  let res;
  try { res = await fetch(url, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined, credentials: 'same-origin' }); }
  catch { throw new ApiError(0, { error: 'אין חיבור לשרת. הפעולה לא נשלחה או שלא התקבל אישור — אפשר לנסות שוב בבטחה, היא לא תירשם פעמיים.' }); }
  const data = await res.json().catch(() => ({}));
  if (res.status === 403 && data.reauth && !opts.noReauth) {
    const ok = await askReauth();
    if (ok) return api(method, url, body, { ...opts, noReauth: true });
  }
  if (res.status === 401 && !opts.public && !data.need2fa) { if (data.enroll) location.hash = '#/enroll'; else if (!/^#\/(login|setup|join)/.test(location.hash)) location.hash = '#/login'; }
  if (!res.ok) throw new ApiError(res.status, data);
  if (data && data.pending && method !== 'GET' && !opts.raw) { pendingNotice(data); throw new PendingSignal(data); }
  return data;
}
export const get = (u) => api('GET', u);
export const newKey = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now() + '-' + Math.random());

// אימות חוזר לפני פעולה רגישה
function askReauth() {
  return new Promise((resolve) => {
    const s = sheet('אימות חוזר', h`
      <p class="muted">לפעולה הזו נדרש אימות נוסף. הזן את הקוד בן 6 הספרות מאפליקציית האימות.</p>
      <label class="f"><span>קוד אימות</span><input id="ra-code" inputmode="numeric" autocomplete="one-time-code" maxlength="11" placeholder="123456"></label>
      <div id="ra-err"></div>
      <button class="btn block" id="ra-ok">אישור</button>`, { onClose: () => resolve(false) });
    const go = async () => {
      try { await api('POST', '/api/auth/reauth', { code: $('#ra-code', s.el).value }, { noReauth: true }); s.close(true); resolve(true); }
      catch (e) { $('#ra-err', s.el).innerHTML = h`<div class="err-box">${e.message}</div>`; }
    };
    $('#ra-ok', s.el).onclick = go;
    $('#ra-code', s.el).onkeydown = (e) => { if (e.key === 'Enter') go(); };
    setTimeout(() => $('#ra-code', s.el).focus(), 50);
  });
}

// ---------- חלון תחתון ----------
export function sheet(title, body, { onClose } = {}) {
  const bg = document.createElement('div');
  bg.className = 'sheet-bg';
  bg.innerHTML = h`<div class="sheet" role="dialog" aria-modal="true"><header><h2>${title}</h2><button class="x" aria-label="סגירה">✕</button></header><div class="sheet-body">${body}</div></div>`.s;
  document.body.appendChild(bg);
  document.body.style.overflow = 'hidden';
  let closed = false;
  const close = (silent) => { if (closed) return; closed = true; bg.remove(); if (!$('.sheet-bg')) document.body.style.overflow = ''; if (!silent && onClose) onClose(); };
  $('.x', bg).onclick = () => close();
  bg.addEventListener('click', (e) => { if (e.target === bg) close(); });
  return { el: $('.sheet-body', bg), close, root: bg };
}

export function toast(msg, bad = false) {
  if (!msg) return;
  const t = document.createElement('div'); t.className = 'toast' + (bad ? ' bad' : ''); t.textContent = msg;
  document.body.appendChild(t); setTimeout(() => t.remove(), bad ? 6000 : 3000);
}

// טופס: שליחה אחת בכל פעם, מפתח חד-פעמי לכל פתיחת טופס (שליחה חוזרת אחרי ניתוק לא נרשמת פעמיים)
export function bindSubmit(root, btnSel, fn) {
  const key = newKey();
  const btn = $(btnSel, root);
  const box = document.createElement('div'); btn.before(box);
  // שותף בפיקוח: כל שמירה נשלחת לאישור המנהל, ואפשר גם לצבור שורות בטיוטה
  if (supervised() && !btn.dataset.direct) {
    btn.textContent = `שלח ל${S.me.ownerName || 'המנהל'} לאישור`;
    const dr = document.createElement('button'); dr.className = 'btn ghost block'; dr.textContent = 'שמירה בטיוטה'; dr.type = 'button';
    btn.after(dr); dr.onclick = () => { S.draftNext = true; btn.onclick(); };
  }
  btn.onclick = async () => {
    if (btn.disabled) { S.draftNext = false; return; }
    btn.disabled = true; const label = btn.textContent; btn.textContent = 'שולח…'; box.innerHTML = '';
    try { await fn(key); }
    catch (e) {
      if (e instanceof PendingSignal) { const bg = root.closest('.sheet-bg'); if (bg) { bg.remove(); if (!document.querySelector('.sheet-bg')) document.body.style.overflow = ''; } return; }
      box.innerHTML = h`<div class="err-box">${e.message}</div>`.s;
    }
    finally { S.draftNext = false; btn.disabled = false; btn.textContent = label; }
  };
}

export const partnerOptions = (sel) => S.partners.map(p => h`<option value="${p.id}" ${Number(sel) === p.id ? raw('selected') : ''}>${p.name}</option>`);
export const field = (label, input, hint) => h`<label class="f"><span>${label}</span>${input}${hint ? h`<div class="hint">${hint}</div>` : ''}</label>`;

// קובץ אסמכתה: צילום מהמצלמה או קובץ, מוקטן ונשלח לשרת (מוצפן שם)
export function fileField(id, label = 'צילום אסמכתה (לא חובה)') {
  return h`<label class="f"><span>${label}</span><input type="file" id="${id}" accept="image/*,application/pdf" capture="environment"><div class="hint" id="${id}-st"></div></label>`;
}
export async function uploadFrom(root, id) {
  const inp = $('#' + id, root); const f = inp?.files?.[0]; if (!f) return null;
  $('#' + id + '-st', root).textContent = 'מעלה…';
  let blob = f, mime = f.type || 'application/octet-stream';
  if (/^image\//.test(mime) && f.size > 900 * 1024) {
    const img = await createImageBitmap(f).catch(() => null);
    if (img) { const sc = Math.min(1, 1800 / Math.max(img.width, img.height)); const c = document.createElement('canvas'); c.width = img.width * sc; c.height = img.height * sc; c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); blob = await new Promise(r => c.toBlob(r, 'image/jpeg', 0.82)); mime = 'image/jpeg'; }
  }
  const data = await new Promise((res) => { const r = new FileReader(); r.onload = () => res(r.result); r.readAsDataURL(blob); });
  const out = await api('POST', '/api/files', { data, mime, name: f.name });
  $('#' + id + '-st', root).textContent = 'צורף ✓';
  return out.id;
}

// תיאור תנועה מהשרת: קטעי טקסט, חלקם קישורים לכרטיס (לקוח, ספק, רכישה)
export const segs = (arr = []) => raw(arr.map(s => s.href && /^#\/[\w/?=&.-]*$/.test(s.href) ? `<a href="${esc(s.href)}">${esc(s.t)}</a>` : esc(s.t)).join(''));
