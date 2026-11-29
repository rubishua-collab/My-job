// ״חיפוש לפי גובה ושליח״ → שליחה לגובה בוואטסאפ: לכל גובה ברשימה — המספר שלו (עם תיקון במקום), וכפתור ששולח לו רק את הרשימה שלו
// לתאריך שמוצג במסך. השליחה ידנית: נפתחת שיחה עם הגובה (בטלפון — אפליקציית וואטסאפ, במחשב — WhatsApp Web) וההודעה כבר כתובה בה.
// • לחיצה כפולה / חזרה למסך / חיבור מחדש לא פותחים שיחה שנייה — פתיחה חוזרת רק בלחיצה מכוונת (״פתח שוב״).
// • ניתוק של העדכונים החיים בלבד: לפני השליחה הרשימה נטענת מהשרת; אם אין חיבור — הבחירה וההודעה נשמרות, מוצג מה מעכב, וממשיכים כשהחיבור חוזר.
import { get, save, uid } from '../api.js';
import { App } from '../app.js';
import { phoneProblem, normPhone, fmtPhone } from '../phone.js';
import { collKey } from '../calc.js';
import { lgText, isoLabel } from './ledger-calc.js';

const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const hhmm = (t) => new Date(t).toLocaleTimeString('en-GB', { timeZone: 'Asia/Jerusalem', hour: '2-digit', minute: '2-digit' });
const touch = () => { try { return matchMedia('(pointer:coarse)').matches && Math.min(screen.width, screen.height) < 820; } catch { return false; } };
// בטלפון: wa.me (פותח את האפליקציה). במחשב: WhatsApp Web ישירות לשיחה עם המספר — wa.me בלי מספר לא פותח שיחה
export const chatUrl = (ph, text) => (touch() ? 'https://wa.me/' + ph + '?text=' : 'https://web.whatsapp.com/send?phone=' + ph + '&text=') + encodeURIComponent(text);
const hash = (s) => { let h = 0; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0; return (h >>> 0).toString(36); };

const CSS = `.lg-send{display:flex;flex-direction:column;gap:6px;padding:8px 10px;border-top:1px dashed var(--line);background:var(--surface)}
.lg-send .lgs-r{display:flex;flex-wrap:wrap;gap:6px 10px;align-items:center}
.lg-send .lgs-ph{font-weight:700;direction:ltr;unicode-bidi:isolate}.lg-send .lgs-miss{color:#c62828;font-weight:700}
.lg-send .lgs-ed{display:flex;flex-wrap:wrap;gap:6px;align-items:center}.lg-send .lgs-ed input{max-width:170px;direction:ltr}
.lg-send .lgs-st{font-size:13.5px;border-radius:8px;padding:6px 9px}
.lg-send .lgs-st.ok{background:var(--ok-bg,#e8f5ec);color:var(--ok-fg,#1e7a3c)}.lg-send .lgs-st.wait{background:var(--warn-bg,#fff4e0);color:var(--warn-fg,#9a5b00)}.lg-send .lgs-st.err{background:#fdecea;color:#c62828}
.lg-send .lgs-grow{flex:1}`;
let styled = false; const style = () => { if (styled) return; styled = true; const s = document.createElement('style'); s.textContent = CSS; document.head.appendChild(s); };

let PH = null, phLoad = null; // מספרי הגובים מהשרת
const loadPhones = (force) => { if (PH && !force) return Promise.resolve(PH); if (!phLoad || force) phLoad = get('/api/collectors/phones').then(x => (PH = x || {})).catch(() => { phLoad = null; return PH || {}; }); return phLoad; };
// מצב לכל גובה + תאריך (נשמר בזיכרון המסך; ״נפתח בוואטסאפ״ נשמר גם במכשיר — כדי שחזרה מוואטסאפ לא תפתח שוב)
const ST = new Map();
const SK = 'lgsend:v1';
const opened = () => { try { return JSON.parse(localStorage.getItem(SK) || '{}'); } catch { return {}; } };
const setOpened = (k, v) => { try { const o = opened(); o[k] = v; const ks = Object.keys(o); if (ks.length > 200) delete o[ks[0]]; localStorage.setItem(SK, JSON.stringify(o)); } catch { /* */ } };

let CTX = null; // { out, V, reload }
export function lgSendMount(out, V, { reload } = {}) {
  style(); const fresh = !CTX || CTX.out !== out; CTX = { out, V, reload };
  if (!App.can || !App.can.finance) return;
  const draw = () => { if (!out.isConnected) return; out.querySelectorAll('section.lg-b[data-rck]').forEach(sec => paint(sec)); };
  if (PH) draw();
  if (fresh) STALE = false; // כניסה למסך — הנתונים נטענו עכשיו מהשרת
  if (fresh || !PH) loadPhones(fresh).then(draw); // כניסה למסך — המספרים העדכניים מהשרת
}
const blockOf = (rck) => CTX && CTX.V.blocks.find(B => B.rck === rck);
const dayOf = (V) => V.R[0] === V.R[1] ? V.R[0] : V.R[0] + '..' + V.R[1];
function msgFor(B) {
  const V = CTX.V;
  return lgText({ ...V, blocks: [B], tot: B.tot, q: '', u: { ...V.u, q: '', pin: { f: 'rc', v: B.rck, l: B.rc } } });
}
const keyOf = (B) => dayOf(CTX.V) + '|' + B.rck;
function stOf(B) { const k = keyOf(B); if (!ST.has(k)) ST.set(k, { k }); return ST.get(k); }

function paint(sec) {
  const B = blockOf(sec.dataset.rck); if (!B) return;
  let row = sec.querySelector(':scope > .lg-send');
  if (!row) { row = document.createElement('div'); row.className = 'lg-send no-print'; sec.querySelector(':scope > .lg-bh').insertAdjacentElement('afterend', row); }
  const st = stOf(B), ph = (PH || {})[collKey(B.rc)] || '', bad = phoneProblem(ph), text = msgFor(B), h = hash(text);
  const op = opened()[st.k];
  const day = CTX.V.R[0] === CTX.V.R[1] ? isoLabel(CTX.V.R[0]) : isoLabel(CTX.V.R[0]) + ' – ' + isoLabel(CTX.V.R[1]);
  const phHTML = st.edit
    ? `<span class="lgs-ed"><label class="small" for="lgs-in-${esc(B.rck)}">מספר וואטסאפ של ${esc(B.rc)}</label><input class="in" id="lgs-in-${esc(B.rck)}" type="tel" inputmode="tel" data-lgs-in="${esc(B.rck)}" value="${esc(st.draft ?? (ph ? fmtPhone(ph) : ''))}" placeholder="050-1234567"><button class="btn sm" type="button" data-lgs-save="${esc(B.rck)}" ${st.saving ? 'disabled' : ''}>${st.saving ? 'שומר…' : (st.after ? 'שמור והמשך לשליחה' : 'שמור מספר')}</button><button class="btn plain sm" type="button" data-lgs-cancel="${esc(B.rck)}">ביטול</button></span>`
    : bad ? `<span class="lgs-miss">${ph ? 'המספר לא תקין' : 'אין מספר וואטסאפ'}</span><button class="btn ghost sm" type="button" data-lgs-edit="${esc(B.rck)}">${ph ? 'תקן מספר' : 'הוסף מספר'}</button>`
      : `<span class="lgs-ph">${esc(fmtPhone(ph))}</span><button class="btn plain sm" type="button" data-lgs-edit="${esc(B.rck)}" aria-label="תקן את המספר של ${esc(B.rc)}">✎ תקן מספר</button>`;
  let stHTML = '';
  if (st.err) stHTML = `<div class="lgs-st err" role="alert">${esc(st.err)}</div>`;
  else if (st.wait) stHTML = `<div class="lgs-st wait" role="status">${esc(st.wait)} <button class="btn sm" type="button" data-lgs-retry="${esc(B.rck)}">נסה שוב</button></div>`;
  else if (st.ready && st.ready.h === h) stHTML = `<div class="lgs-st ok" role="status">${esc(st.ready.note)} <a class="btn wa sm" data-lgs-open="${esc(B.rck)}" data-lgs-ready href="${esc(chatUrl(normPhone(ph), text))}" target="_blank" rel="noopener">פתח בוואטסאפ</a></div>`;
  else if (op) stHTML = `<div class="lgs-st ok" role="status">נפתח בוואטסאפ · ${esc(hhmm(op.at))} — השליחה עצמה נעשית בוואטסאפ (לא ידוע לתוכנה אם ההודעה נשלחה בפועל).${op.h !== h ? ' <b>הרשימה השתנתה מאז.</b>' : ''} <a href="${esc(chatUrl(op.ph || normPhone(ph), text))}" target="_blank" rel="noopener" data-lgs-open="${esc(B.rck)}" class="small">לא נפתח? פתח כאן</a></div>`;
  const armed = st.armed && Date.now() < st.armed;
  row.innerHTML = `<div class="lgs-r"><b>שליחה ל${esc(B.rc)}:</b>${phHTML}<span class="lgs-grow"></span>
      <button class="btn wa sm" type="button" data-lgs-send="${esc(B.rck)}" ${st.busy ? 'disabled' : ''} aria-label="שלח ל${esc(B.rc)} את הרשימה שלו ל-${esc(day)} בוואטסאפ">${st.busy ? 'בודק שהרשימה עדכנית…' : armed ? 'לחץ שוב לפתיחה נוספת' : op ? 'פתח שוב בוואטסאפ' : `שלח ל${esc(B.rc)} בוואטסאפ`}</button></div>
    <div class="small muted">רק הרשימה של ${esc(B.rc)} · ${esc(day)} · ${B.tot.clients} לקוחות · נשלח ידנית מוואטסאפ</div>${stHTML}`;
  if (st.edit && st.focus) { st.focus = false; const i = row.querySelector('[data-lgs-in]'); if (i) { i.focus(); i.setSelectionRange(i.value.length, i.value.length); } }
}
const repaint = (rck) => { if (!CTX || !CTX.out.isConnected) return; const sec = CTX.out.querySelector(`section.lg-b[data-rck="${window.CSS.escape(rck)}"]`); if (sec) paint(sec); };

// פתיחת השיחה — באותה לחיצה (אחרת הדפדפן חוסם חלון חדש)
function openChat(B, ph, text) {
  const a = document.createElement('a'); a.href = chatUrl(ph, text); a.target = '_blank'; a.rel = 'noopener'; document.body.appendChild(a); a.click(); a.remove();
  const st = stOf(B); setOpened(st.k, { at: Date.now(), h: hash(text), ph });
  st.ready = null; st.wait = null; st.err = null; st.guard = Date.now() + 2000; st.armed = 0;
}
// הרשימה עדכנית? כשהעדכונים החיים מחוברים — כן. אחרת (או אחרי חזרה מניתוק) — טוענים מהשרת לפני השליחה
// אחרי ניתוק (גם אם החיבור כבר חזר לבד) — ייתכן שפוספסו עדכונים: הרשימה ״לא מאומתת״ עד שנטענת שוב מהשרת
let STALE = false;
const liveFresh = () => !STALE && App.liveOk !== false && App.live && App.live.readyState === 1 && navigator.onLine !== false;
const catchUp = () => { if (!STALE || !CTX || !CTX.out.isConnected || !CTX.reload || document.hidden) return; CTX.reload().then(() => { STALE = false; }).catch(() => {}); };
window.addEventListener('live-state', (e) => { if (!e.detail.ok) STALE = true; else catchUp(); });
window.addEventListener('offline', () => { STALE = true; });
document.addEventListener('visibilitychange', () => { if (document.hidden) return; if (!App.live || App.live.readyState !== 1) STALE = true; catchUp(); });
async function refresh(B) {
  const st = stOf(B), rck = B.rck;
  st.busy = true; st.wait = null; st.err = null; repaint(rck);
  try {
    if (navigator.onLine === false) throw Object.assign(new Error('offline'), { network: true });
    await Promise.all([CTX.reload ? CTX.reload() : null, loadPhones(true)]);
    st.busy = false; STALE = false;
    const B2 = blockOf(rck); // אחרי הטעינה — הנתונים החדשים
    if (!B2) { st.err = 'אחרי הטעינה מהשרת אין ל' + B.rc + ' איסופים ביום הזה — לא נשלח דבר.'; return repaint(rck); }
    const ph = (PH || {})[collKey(B2.rc)] || '';
    if (phoneProblem(ph)) { st.edit = true; st.after = true; st.focus = true; return repaint(rck); }
    stOf(B2).ready = { h: hash(msgFor(B2)), note: 'הרשימה נטענה מהשרת ועדכנית ✓' };
    repaint(rck);
  } catch (e) {
    st.busy = false;
    st.wait = navigator.onLine === false ? 'אין חיבור לאינטרנט — וואטסאפ לא יוכל לשלוח עכשיו. הבחירה וההודעה שמורות; כשהחיבור יחזור הרשימה תיטען שוב ותוכל לפתוח.'
      : 'אין חיבור לשרת — לא ניתן לוודא שהרשימה עדכנית. הבחירה וההודעה שמורות; ננסה שוב כשהחיבור יחזור.';
    st.pendingRetry = true; repaint(rck);
  }
}
window.addEventListener('online', () => { if (!CTX) return; ST.forEach((st) => { if (st.pendingRetry) { st.pendingRetry = false; const B = CTX.V.blocks.find(x => keyOf(x) === st.k); if (B) refresh(B); } }); });

document.addEventListener('click', async (e) => {
  const t = e.target; if (!CTX || !t.closest || !t.closest('.lg-send')) return;
  const rckOf = (a) => t.closest('[' + a + ']')?.getAttribute(a);
  let rck;
  if ((rck = rckOf('data-lgs-open'))) { const B = blockOf(rck); if (B) { const st = stOf(B), ph = normPhone((PH || {})[collKey(B.rc)] || ''); setOpened(st.k, { at: Date.now(), h: hash(msgFor(B)), ph }); st.ready = null; st.guard = Date.now() + 2000; setTimeout(() => repaint(rck), 0); } return; }
  if ((rck = rckOf('data-lgs-edit'))) { const B = blockOf(rck); if (!B) return; const st = stOf(B); st.edit = true; st.after = false; st.focus = true; st.draft = undefined; st.err = null; return repaint(rck); }
  if ((rck = rckOf('data-lgs-cancel'))) { const B = blockOf(rck); if (!B) return; const st = stOf(B); st.edit = false; st.after = false; st.draft = undefined; st.err = null; return repaint(rck); }
  if ((rck = rckOf('data-lgs-retry'))) { const B = blockOf(rck); if (B) refresh(B); return; }
  if ((rck = rckOf('data-lgs-save'))) {
    const B = blockOf(rck); if (!B) return; const st = stOf(B); if (st.saving) return;
    const raw = st.draft ?? CTX.out.querySelector(`[data-lgs-in="${window.CSS.escape(rck)}"]`)?.value ?? '';
    const bad = phoneProblem(raw); if (bad) { st.err = (bad === 'אין מספר טלפון' ? 'כתוב מספר נייד' : bad) + ' — למשל 050-1234567'; st.focus = true; return repaint(rck); }
    st.saving = true; st.err = null; st.op = st.op || uid(); repaint(rck);
    try {
      const r = await save('POST', '/api/collectors/phone', { name: B.rc, phone: raw, opId: st.op }, { queue: false, label: 'מספר וואטסאפ של ' + B.rc });
      PH = { ...(PH || {}), [r.key]: r.phone }; st.op = null; st.saving = false; st.edit = false; st.draft = undefined;
      if (st.after) { st.after = false; st.ready = { h: hash(msgFor(blockOf(rck) || B)), note: 'המספר נשמר ✓ — ממשיכים מאותה נקודה:' }; }
    } catch (x) { st.saving = false; st.err = x.network ? 'המספר לא נשמר — אין חיבור. המספר נשאר כאן; לחץ ״שמור״ שוב כשהחיבור חוזר.' : x.message; }
    return repaint(rck);
  }
  if ((rck = rckOf('data-lgs-send'))) {
    const B = blockOf(rck); if (!B) return; const st = stOf(B);
    if (st.busy || (st.guard && Date.now() < st.guard)) return; // לחיצה כפולה
    const ph = (PH || {})[collKey(B.rc)] || '';
    if (phoneProblem(ph)) { st.edit = true; st.after = true; st.focus = true; st.err = null; return repaint(rck); } // תיקון המספר ואז ממשיכים
    const op = opened()[st.k];
    if (op && !(st.armed && Date.now() < st.armed)) { st.armed = Date.now() + 6000; st.guard = Date.now() + 900; /* הלחיצה השנייה של לחיצה כפולה לא נחשבת */ repaint(rck); setTimeout(() => repaint(rck), 6100); return; } // כבר נפתח — פתיחה נוספת רק בלחיצה מכוונת
    if (!liveFresh()) return refresh(B); // העדכונים החיים מנותקים — קודם מוודאים שהרשימה עדכנית
    openChat(B, normPhone(ph), msgFor(B)); repaint(rck);
  }
});
document.addEventListener('input', (e) => { const i = e.target.closest && e.target.closest('[data-lgs-in]'); if (!i || !CTX) return; const B = blockOf(i.dataset.lgsIn); if (B) stOf(B).draft = i.value; });
document.addEventListener('keydown', (e) => { const i = e.target.closest && e.target.closest('[data-lgs-in]'); if (i && e.key === 'Enter') { e.preventDefault(); CTX.out.querySelector(`[data-lgs-save="${window.CSS.escape(i.dataset.lgsIn)}"]`)?.click(); } });
