// ״בקשות הלוואה״ בפיצול ובאיסוף היום: בקשה שהועברה מ״בקשות להלוואה״ מוצגת כאן מתוך הבקשה עצמה (a._lreq מהשרת),
// ולכן היא לא נספרת בגביות או בהוצאות עד אישור המסירה. באיסוף היום: ״איזה גובה מסר את הכסף?״ + ״אשר שההלוואה ניתנה ללקוח״
// — השרת רושם הוצאה אחת ״מתן הלוואה״ לפי מזהה הבקשה (server/features/loan-flow.js).
import { save, uid } from '../api.js';
import { $, $$, esc, fmt, money, dmy, toast } from '../ui.js';
import { accountPanel } from '../registry.js';
import { collectorsList } from '../expense-form.js';
import { num } from '../calc.js';
import { chkOk } from './loans-box.js';
import { stPill, dstOf, lraCss, dtIL } from './loan-assign-ui.js';
export const CHK_MSG = 'כדי לסגור את הבקשה, יש להזין לכמה שיקים חולקה ההלוואה';
export const chkLine = (q) => chkOk(q.chk) ? `מספר שיקים: <b class="num">${+q.chk}</b>` : (q.given ? '<span class="pill warn">מספר שיקים לא הוזן</span> <span class="small muted">— אפשר להשלים ב״בקשות להלוואה״ (עריכה)</span>' : '');

const ST = new Map(); // מזהה בקשה -> { c, op, busy, err }
let COLLS = null;
import { onColls } from '../colls.js';
onColls(() => { COLLS = null; });
const remOf = (q) => q.given ? num(q.given.left) : num(q.hand ?? q.amount);
const st = (id, q) => { if (!ST.has(id)) ST.set(id, { c: (q && q.asg && q.asg.c) || '', k: q && chkOk(q.chk) ? String(+q.chk) : '', a: q ? String(remOf(q)) : '', src: 'worker', note: '', op: uid(), busy: false, err: '', chkErr: false }); return ST.get(id); };

export const lreqStatus = (q) => { lraCss(); const G = q.given, P = G ? (G.parts || [{ a: G.a, c: G.c, t: G.t, src: 'worker' }]) : [];
  return stPill(q) + (q.asg && !G ? ` <span class="small">עובד/גובה שמוסר: <b>${esc(q.asg.c)}</b></span>` : '') +
    (G ? ' ' + P.map((p, i) => `<span class="small">${P.length > 1 ? 'מסירה ' + (i + 1) + ': ' : ''}<b>${fmt(num(p.a))} ₪</b> ע״י <b>${esc(p.c)}</b>${p.t ? ` · שעת מסירה <span class="num">${esc(p.t)}</span>` : p.at ? ' · ' + esc(dtIL(p.at)) : ''}${p.src === 'mgr' ? ' · מכספי המנהל (לא מנוכה)' : ''}</span>`).join(' · ') + (num(G.left) > 0.005 ? ` <span class="small">· נשאר למסור <b>${fmt(num(G.left))} ₪</b></span>` : '') : ''); };

const CSS = `.lrq-item{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:4px 12px;align-items:center;border:1px solid var(--line);border-radius:10px;padding:10px 12px;margin:8px 0;background:var(--surface)}
.lrq-item.given{border-color:var(--ok-fg)}
.lrq-nm{font-weight:700;font-size:16px;overflow-wrap:anywhere}.lrq-amt{font-weight:700;font-size:17px;white-space:nowrap}
.lrq-full{grid-column:1/-1}.lrq-note{white-space:pre-wrap;overflow-wrap:anywhere;font-size:13.5px;background:var(--field);border:1px solid var(--line);border-radius:6px;padding:6px 10px}
.lrq-give{display:flex;flex-wrap:wrap;gap:8px;align-items:flex-end}.lrq-give label{flex:1 1 180px}.lrq-give .btn{flex:1 1 200px}`;
let cssDone = false;
const css = () => { if (cssDone) return; cssDone = true; const s = document.createElement('style'); s.textContent = CSS; document.head.appendChild(s); };

function itemHTML(q, work) {
  const s = st(q.id, q);
  const ds = dstOf(q), canGive = work && (ds === 'wait' || ds === 'asg' || ds === 'part');
  const give = canGive ? `<div class="lrq-full lrq-give no-print">
      <label class="f">איזה גובה מסר את הכסף?<select class="in" data-lrc="${esc(q.id)}" ${s.busy ? 'disabled' : ''}><option value="">בחר גובה…</option>${(COLLS || []).map(c => `<option ${s.c === c ? 'selected' : ''}>${esc(c)}</option>`).join('')}${s.c && COLLS && !COLLS.includes(s.c) ? `<option selected>${esc(s.c)}</option>` : ''}</select></label>
      <label class="f">כמה נמסר ללקוח בפועל?<input class="in num" data-lra-a="${esc(q.id)}" inputmode="decimal" value="${esc(s.a)}" autocomplete="off" ${s.busy ? 'disabled' : ''}></label>
      <label class="f">מאיזה כסף?<select class="in" data-lra-src="${esc(q.id)}" ${s.busy ? 'disabled' : ''}><option value="worker"${s.src === 'worker' ? ' selected' : ''}>מהכסף שאצל העובד (נרשם כהוצאה שלו)</option><option value="mgr"${s.src === 'mgr' ? ' selected' : ''}>המנהל מסר ישירות (לא מנוכה מהעובד)</option></select></label>
      <label class="f">הערה (לא חובה)<input class="in" data-lra-n="${esc(q.id)}" value="${esc(s.note)}" maxlength="300" autocomplete="off" ${s.busy ? 'disabled' : ''}></label>
      <label class="f">לכמה שיקים חולקה ההלוואה?<input class="in num${s.chkErr ? ' bad' : ''}" data-lrk="${esc(q.id)}" inputmode="numeric" pattern="[0-9]*" value="${esc(s.k)}" placeholder="למשל 10" autocomplete="off" ${s.busy ? 'disabled' : ''} aria-invalid="${s.chkErr}"></label>
      <button class="btn" data-lrok="${esc(q.id)}" ${!s.c || s.busy ? 'disabled' : ''}>${s.busy ? 'שומר…' : (ds === 'part' ? 'אשר מסירה של היתרה' : 'אשר שההלוואה ניתנה ללקוח')}</button>
      ${s.err ? `<div class="note err lrq-full" role="alert" style="flex-basis:100%">${esc(s.err)}${s.chkErr ? '' : ' לחץ שוב ״אשר שההלוואה ניתנה ללקוח״ — ההוצאה לא תירשם פעמיים.'}</div>` : ''}</div>` : '';
  return `<div class="lrq-item${q.given ? ' given' : ''}" data-lrq="${esc(q.id)}"><span class="lrq-nm">${esc(q.name)}</span><span class="lrq-amt">${money(num(q.amount))}</span>
    <div class="lrq-full small muted">סכום ההלוואה שנרשם: <b>${money(num(q.amount))}</b>${q.lk === 'renew' ? ` · קיזוז חוב קודם: <b>${money(num(q.offset))}</b>` : ''} · ${q.given ? `הלקוח קיבל בפועל: <b>${money(num(q.given.a))}</b>` : `סכום למסירה ללקוח: <b>${money(num(q.hand ?? q.amount))}</b>`} · תאריך הבקשה: <span class="num">${esc(dmy(q.date))}</span>${q.phone ? ` · <a href="tel:${esc(q.phone)}">${esc(q.phone)}</a>` : ''}</div>
    ${String(q.note || '').trim() ? `<div class="lrq-full lrq-note">${esc(q.note)}</div>` : ''}
    ${chkLine(q) ? `<div class="lrq-full small">${chkLine(q)}</div>` : ''}
    <div class="lrq-full lrq-st">${lreqStatus(q)}</div>${give}</div>`;
}
function panel(ctx, work) {
  const L = ctx.a._lreq || []; if (!L.length) return '';
  css();
  return `<div class="card" id="lrq-panel"><div class="row sp"><h2>בקשות הלוואה</h2><span class="small muted">${L.length === 1 ? 'בקשה אחת' : L.length + ' בקשות'}</span></div>
    <p class="small muted" style="margin:0">${work || L.some(q => q.xfer && (q.xfer.kind || 'split') === ctx.a.kind) ? 'הסכום לא נכלל בגביות או בהוצאות. אחרי אישור המסירה נרשמת הוצאה אחת ״מתן הלוואה״ על שם הגובה שמסר, באיסוף היום של התאריך.' : 'מוצג גם ב״איסוף יום״ של אותו תאריך. לא נכלל בסכומי הפיצול, בגביות או בהוצאות.'}</p>
    ${L.map(q => itemHTML(q, work || !!(q.xfer && (q.xfer.kind || 'split') === ctx.a.kind))).join('')}</div>`; // אישור המסירה — באיסוף יום, או בלשונית שהבקשה שובצה אליה
}
function repaint(ctx, focus) { const el = $('#lrq-panel', ctx.view); if (!el) return; el.outerHTML = panel(ctx, ctx.a.kind === 'work'); bindWork(ctx); if (focus) { const i = $(`[data-lrk="${window.CSS.escape(focus)}"]`, ctx.view); if (i) { i.scrollIntoView({ block: 'center' }); i.focus(); } } }
function bindWork(ctx) {
  const box = $('#lrq-panel', ctx.view); if (!box) return;
  if (!COLLS && (ctx.a._lreq || []).some(q => !q.given)) collectorsList().then(l => { COLLS = l; repaint(ctx); });
  $$('[data-lrc]', box).forEach(sel => sel.onchange = () => { const s = st(sel.dataset.lrc); s.c = sel.value; s.err = ''; repaint(ctx); });
  $$('[data-lra-a]', box).forEach(i => i.oninput = () => { st(i.dataset.lraA).a = i.value.trim(); });
  $$('[data-lra-n]', box).forEach(i => i.oninput = () => { st(i.dataset.lraN).note = i.value; });
  $$('[data-lra-src]', box).forEach(i => i.onchange = () => { st(i.dataset.lraSrc).src = i.value; });
  $$('[data-lrk]', box).forEach(i => i.oninput = () => { const s = st(i.dataset.lrk); s.k = i.value.trim(); if (s.chkErr && chkOk(s.k)) { s.chkErr = false; s.err = ''; } });
  $$('[data-lrok]', box).forEach(b => b.onclick = async () => {
    const id = b.dataset.lrok, s = st(id); if (s.busy || !s.c) return;
    const inp = $(`[data-lrk="${window.CSS.escape(id)}"]`, box); if (inp) s.k = inp.value.trim();
    if (!chkOk(s.k)) { s.chkErr = true; s.err = CHK_MSG; return repaint(ctx, id); } // הבקשה נשארת פתוחה, הסמן עובר לשדה
    s.busy = true; s.err = ''; s.chkErr = false; repaint(ctx);
    try {
      const r = await save('POST', '/api/loan-req/give', { id, c: s.c, chk: +s.k, a: String(s.a).replace(/[^\d.]/g, ''), src: s.src, note: s.note, opId: s.op }, { queue: false, label: 'אישור מסירת הלוואה' });
      const q = (ctx.a._lreq || []).find(x => x.id === id); if (q) { q.given = r.given; if (r.chk) q.chk = r.chk; }
      ST.delete(id);
      toast(r.already ? 'המסירה כבר נרשמה' : `נשמר: נמסרו ${fmt(num(r.part.a))} ₪ ע״י ${r.part.c}${r.part.src === 'mgr' ? ' (מכספי המנהל — בלי הוצאה לעובד)' : ' · נרשמה הוצאה ״מתן הלוואה״'}${num(r.given.left) > 0.005 ? ` · נשאר למסור ${fmt(num(r.given.left))} ₪` : ''}`);
      await ctx.reload(); // ההוצאה החדשה, הנטו של הגובה וסיכומי היום — מהשרת
    } catch (e) {
      s.busy = false;
      if (!e.network && /שיקים/.test(e.message || '')) { s.chkErr = true; s.err = CHK_MSG; return repaint(ctx, id); }
      s.err = 'האישור לא נשמר: ' + (e.network ? 'אין תשובה מהשרת (בעיית קליטה).' : e.message); repaint(ctx);
    }
  });
}
accountPanel('split', (ctx) => panel(ctx, false), bindWork);
accountPanel('work', (ctx) => panel(ctx, true), bindWork);
accountPanel('morning', (ctx) => panel(ctx, false), bindWork);
accountPanel('collectors', (ctx) => panel(ctx, false), bindWork);
