// ״הערות מנהל״ — התצוגה והחלון: משותף לדף הגבייה של המנהל (איסוף כללי), למסך ״איסוף יום״ ולדף הגבייה של הגובה.
// ההערה מוצגת כשורה קומפקטית מתחת לשם הלקוח: אדום בוהק, מודגש, מלוא הטקסט (גולש לשורה נוספת לפי הצורך) — גם אחרי ״נאסף״.
import { MN_DUR, mnCheck } from './mnotes-lib.js';
import { collKey, cleanColl } from './calc.js';

const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const dmy = (iso) => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso || ''); return m ? `${m[3]}.${m[2]}.${m[1]}` : (iso || ''); };
const whenIL = (t) => { try { return new Date(t).toLocaleString('he-IL', { timeZone: 'Asia/Jerusalem', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }).replace(',', ''); } catch { return ''; } };
export const todayIL = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Jerusalem' });

const CSS = `
.mn-box{grid-column:2/-1;display:block;margin:2px 0;padding:3px 8px;border-inline-start:3px solid transparent;border-radius:6px;direction:rtl;text-align:right;font-size:14px;line-height:1.4;cursor:pointer;background:none;opacity:1!important;text-decoration:none!important;filter:none!important;-webkit-tap-highlight-color:transparent}
.mn-box:hover,.mn-box:focus-visible{background:#fff4f4;outline:none}
.mn-box+.mn-box{margin-top:0}
.cp-n .mn-box{padding:1px 0;border:0;margin:2px 0 1px}
.wnotes .mn-box{margin:0}
.mn-t{color:#FF0000;font-weight:800;white-space:pre-wrap;overflow-wrap:anywhere;word-break:break-word;text-decoration:none!important}
.mn-mk{font-size:12px;font-weight:700;margin-inline-start:6px;white-space:nowrap}.mn-mk.ok{color:#1e7a3c}.mn-mk.wait{color:#9a5b00}
.mn-dlg .mn-big{color:#FF0000;font-weight:800;font-size:18px;line-height:1.45;white-space:pre-wrap;overflow-wrap:anywhere;margin:6px 0 4px}
.mn-dur{font-weight:600;color:#7a1f1f;font-size:12.5px;background:#ffe0e0;border-radius:999px;padding:1px 8px}
.mn-f{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-top:8px;font-size:13px;color:#5b1a1a}
.mn-f .mn-ok{color:#1e7a3c;font-weight:700}.mn-f .mn-wait{color:#9a5b00;font-weight:700}
.mn-btn{font:inherit;font-size:13.5px;font-weight:700;border:1.5px solid #c40000;background:#fff;color:#a00000;border-radius:10px;padding:6px 12px;min-height:36px;cursor:pointer}
.mn-btn.mn-ack{background:#1e7a3c;border-color:#1e7a3c;color:#fff}
.mn-btn:disabled{opacity:.6}
.mn-add{font:inherit;font-weight:700}
.mn-bg{position:fixed;inset:0;background:rgba(15,23,42,.45);z-index:1000;display:flex;align-items:flex-end;justify-content:center}
@media(min-width:640px){.mn-bg{align-items:center}}
.mn-dlg{background:#fff;color:#111;width:100%;max-width:520px;max-height:92vh;overflow:auto;border-radius:16px 16px 0 0;padding:16px 16px calc(16px + env(safe-area-inset-bottom));direction:rtl;text-align:right;box-shadow:0 -8px 30px rgba(0,0,0,.25)}
@media(min-width:640px){.mn-dlg{border-radius:16px}}
.mn-dlg h2{margin:0 0 2px;font-size:19px}.mn-dlg .mn-sub{color:#555;font-size:14px;margin-bottom:10px}
.mn-dlg textarea{width:100%;box-sizing:border-box;min-height:110px;font:inherit;font-size:17px;font-weight:700;color:#c00000;border:2px solid #e3a0a0;border-radius:12px;padding:10px;resize:vertical;direction:rtl}
.mn-dlg fieldset{border:0;padding:0;margin:12px 0 0}.mn-dlg legend{font-weight:700;margin-bottom:6px}
.mn-dlg .mn-r{display:flex;align-items:center;gap:8px;padding:6px 0;font-size:16px}
.mn-dlg .mn-r input[type=radio]{width:20px;height:20px}
.mn-dlg input[type=date]{font:inherit;font-size:16px;padding:6px 8px;border:1px solid #bbb;border-radius:8px}
.mn-dlg .mn-row{display:flex;gap:8px;flex-wrap:wrap;margin-top:14px}
.mn-dlg .mn-row button{font:inherit;font-size:16px;font-weight:700;border-radius:12px;padding:10px 18px;min-height:44px;cursor:pointer;border:1.5px solid #1d3a6b;background:#fff;color:#1d3a6b}
.mn-dlg .mn-row .mn-save{background:#1d3a6b;color:#fff}
.mn-dlg .mn-row .mn-del{border-color:#c00000;color:#c00000;margin-inline-start:auto}
.mn-dlg .mn-err{margin-top:10px;background:#fdecec;color:#8a0000;border:1px solid #f1b0b0;border-radius:10px;padding:8px 10px;font-weight:700}
.mn-dlg .mn-cnt{font-size:12px;color:#666;text-align:left}
`;
let cssDone = false;
export function mnCss() { if (cssDone || typeof document === 'undefined') return; cssDone = true; const s = document.createElement('style'); s.id = 'mn-css'; s.textContent = CSS; document.head.appendChild(s); }

const durTxt = (n) => n.dur === 'perm' ? 'קבועה' : n.dur === 'until' ? 'עד ' + dmy(n.until) : 'להיום';
// מצב קריאה למנהל: לפי הגובה האחראי של השורה (ואם קראו גובים אחרים — גם הם)
function ackLine(n, c) {
  const ck = collKey(cleanColl(c)), A = Object.entries(n.acks || {}), cur = ck ? A.find(([kk]) => kk === ck) : null;
  const others = A.filter(([kk]) => kk !== ck).map(([, a]) => `${esc(a.c)} ${esc(whenIL(a.at))}`);
  return (cur ? `<span class="mn-ok">✓ נקרא ע״י ${esc(cur[1].c)} · ${esc(whenIL(cur[1].at))}</span>` : `<span class="mn-wait">⏳ ממתין לקריאה${c ? ' של ' + esc(c) : ''}</span>`) + (others.length ? `<span>נקרא גם ע״י ${others.join(', ')}</span>` : '');
}
// הערות של שורה — שורה קומפקטית אדומה ומודגשת מתחת לשם הלקוח (כמו שורת ההערה ״✎״). לחיצה פותחת את הפעולות (mnActOpen):
// mode 'mgr' (מצב קריאה, עריכה, מחיקה) / 'coll' (״קראתי והבנתי״) / 'view' (קריאה בלבד)
export function mnBlockHTML(notes, { mode = 'view', c = '', rk = '' } = {}) {
  notes = (notes || []).filter(n => n && String(n.text || '').trim());
  if (!notes.length) return ''; // בלי טקסט — בלי שורה
  mnCss();
  const ck = collKey(cleanColl(c));
  return notes.map(n => {
    const mk = mode === 'coll' ? (n.ack ? '<span class="mn-mk ok" title="קראת ואישרת">✓</span>' : '<span class="mn-mk wait">· לחץ לאישור קריאה</span>')
      : mode === 'mgr' && ck && (n.acks || {})[ck] ? `<span class="mn-mk ok" title="נקרא ע״י ${esc(c)}">✓</span>` : '';
    return `<div class="mn-box" data-mnline="${esc(n.id)}" data-mnmode="${esc(mode)}" data-mnc="${esc(c || '')}" data-mnrk="${esc(rk)}" role="button" tabindex="0" aria-label="הערת מנהל: ${esc(n.text)}"><span class="mn-t">${esc(n.text)}</span>${mk}</div>`;
  }).join('');
}
// חלון הפעולות של הערה (נפתח בלחיצה על השורה). on: { edit, del, ack } — לפי ההרשאה (mode)
export function mnActOpen(n, { mode = 'view', c = '', on = {} } = {}) {
  mnCss();
  const bg = document.createElement('div'); bg.className = 'mn-bg';
  bg.innerHTML = `<div class="mn-dlg" role="dialog" aria-modal="true" aria-labelledby="mn-at"><h2 id="mn-at">הערת מנהל <span class="mn-dur">${esc(durTxt(n))}</span></h2>${n.n ? `<div class="mn-sub">${esc(n.n)}</div>` : ''}
    <div class="mn-big">${esc(n.text)}</div>
    ${mode === 'mgr' ? `<div class="mn-f">${ackLine(n, c)}</div>` : mode === 'coll' && n.ack ? `<div class="mn-f"><span class="mn-ok">✓ קראת ואישרת · ${esc(whenIL(n.ack.at))}</span></div>` : ''}
    <div class="mn-row">${mode === 'coll' && !n.ack ? `<button type="button" class="mn-save mn-ack" data-mnack="${esc(n.id)}" data-mnver="${esc(n.ver || 1)}">✓ קראתי והבנתי</button>` : ''}${mode === 'mgr' ? `<button type="button" class="mn-save" data-mnedit="${esc(n.id)}">עריכה</button>` : ''}<button type="button" id="mn-cl">סגור</button>${mode === 'mgr' ? `<button type="button" class="mn-del" data-mndel="${esc(n.id)}">מחיקה</button>` : ''}</div></div>`;
  document.body.appendChild(bg);
  const close = () => { bg.remove(); document.removeEventListener('keydown', onKey); };
  const onKey = (e) => { if (e.key === 'Escape') close(); };
  document.addEventListener('keydown', onKey);
  bg.addEventListener('click', (e) => {
    e.stopPropagation();
    if (e.target === bg || e.target.id === 'mn-cl') return close();
    const b = e.target.closest('[data-mnack],[data-mnedit],[data-mndel]'); if (!b) return;
    close();
    if (b.dataset.mnack && on.ack) on.ack(n, +b.dataset.mnver || 1); else if (b.dataset.mnedit && on.edit) on.edit(n); else if (b.dataset.mndel && on.del) on.del(n);
  });
  setTimeout(() => { const f = bg.querySelector('.mn-row button'); try { f && f.focus({ preventScroll: true }); } catch { /* */ } }, 30);
  return { close };
}
// מקלדת: Enter / רווח על שורת הערה = לחיצה
if (typeof document !== 'undefined') document.addEventListener('keydown', (e) => { const t = e.target; if ((e.key === 'Enter' || e.key === ' ') && t && t.dataset && t.dataset.mnline) { e.preventDefault(); t.click(); } });
export const mnAddBtnHTML = (rk, cls = 'btn ghost sm') => `<button type="button" class="${cls} mn-add" data-mnadd="${esc(rk)}">📝 הוסף הערה</button>`;

// ---- שרת ----
const opId = () => 'mn' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
async function call(method, url, body) {
  let r; try { r = await fetch(url, { method, credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined }); }
  catch { const e = new Error('אין חיבור לשרת — ההערה לא נשמרה. הטקסט נשמר בחלון, נסה שוב.'); e.net = 1; throw e; }
  const j = await r.json().catch(() => ({})); if (!r.ok) { const e = new Error(j.error || 'השמירה נכשלה'); e.status = r.status; throw e; } return j;
}
export const mnLoad = (date) => call('GET', '/api/mnotes?date=' + encodeURIComponent(date)).then(j => j.notes || []);
export const mnDelete = (id) => call('DELETE', '/api/mnotes/' + encodeURIComponent(id));
export const mnAck = (tok, id, ver) => call('POST', '/api/public/coll/' + encodeURIComponent(tok) + '/mnote/' + encodeURIComponent(id) + '/ack', { ver });

// החלון: הוספה (row) או עריכה (note). onDone(note|null) אחרי שמירה / מחיקה. בשגיאה — החלון נשאר פתוח עם הטקסט
export function mnOpen({ row, note, date, work, onDone }) {
  mnCss();
  const today = todayIL(), n = note || {}, dur = n.dur || 'today';
  const bg = document.createElement('div'); bg.className = 'mn-bg';
  bg.innerHTML = `<div class="mn-dlg" role="dialog" aria-modal="true" aria-labelledby="mn-tt">
    <h2 id="mn-tt">${note ? 'עריכת הערת מנהל' : '📝 הערת מנהל'}</h2><div class="mn-sub">${esc((row && row.n) || n.n || '')}${row && row.t ? ' · שעה ' + esc(row.t) : ''}</div>
    <label for="mn-in" style="font-weight:700;display:block;margin-bottom:4px">ההערה</label>
    <textarea id="mn-in" rows="4" maxlength="2000" placeholder="למשל: להתקשר אליי לפני ההגעה ללקוח!">${esc(n.text || '')}</textarea><div class="mn-cnt"><span id="mn-cnt">${(n.text || '').length}</span>/2000</div>
    <fieldset><legend>משך ההערה</legend>
      <label class="mn-r"><input type="radio" name="mn-dur" value="today"${dur === 'today' ? ' checked' : ''}> ${MN_DUR.today} <span style="color:#666;font-size:13px">(${esc(dmy(n.date || date || today))})</span></label>
      <label class="mn-r"><input type="radio" name="mn-dur" value="perm"${dur === 'perm' ? ' checked' : ''}> ${MN_DUR.perm}</label>
      <label class="mn-r"><input type="radio" name="mn-dur" value="until"${dur === 'until' ? ' checked' : ''}> ${MN_DUR.until}: <input type="date" id="mn-until" value="${esc(n.until || '')}" min="${esc(n.date || date || today)}" aria-label="תאריך סיום ההערה"></label>
    </fieldset>
    ${note ? '<div style="font-size:13px;color:#7a4b00;margin-top:8px">שינוי של ההערה מאפס את אישור הקריאה — הגובה יתבקש לאשר מחדש.</div>' : ''}
    <div class="mn-err" id="mn-err" role="alert" hidden></div>
    <div class="mn-row"><button type="button" class="mn-save" id="mn-save">שמור</button><button type="button" id="mn-cancel">ביטול</button>${note ? '<button type="button" class="mn-del" id="mn-del">מחק הערה</button>' : ''}</div></div>`;
  document.body.appendChild(bg);
  const q = (s) => bg.querySelector(s), ta = q('#mn-in'), errBox = q('#mn-err');
  const y = window.scrollY, close = () => { bg.remove(); document.removeEventListener('keydown', onKey); window.scrollTo(0, y); };
  const showErr = (m) => { errBox.hidden = !m; errBox.textContent = m || ''; };
  const onKey = (e) => { if (e.key === 'Escape') close(); };
  document.addEventListener('keydown', onKey);
  ta.addEventListener('input', () => { q('#mn-cnt').textContent = ta.value.length; showErr(''); });
  q('#mn-until').addEventListener('focus', () => { q('input[value=until]').checked = true; });
  q('#mn-until').addEventListener('input', () => { q('input[value=until]').checked = true; });
  bg.addEventListener('click', (e) => { if (e.target === bg) close(); });
  q('#mn-cancel').onclick = close;
  let busy = false, op = opId();
  q('#mn-save').onclick = async () => {
    if (busy) return;
    const body = { text: ta.value, dur: (bg.querySelector('input[name=mn-dur]:checked') || {}).value || 'today', until: q('#mn-until').value, date: n.date || date || today };
    const v = mnCheck(body, today); if (v.err) { showErr(v.err); (v.err.includes('תאריך') ? q('#mn-until') : ta).focus(); return; }
    busy = true; const b = q('#mn-save'); b.disabled = true; b.textContent = 'שומר…';
    try {
      const out = await call('POST', '/api/mnotes', { ...body, ...(note ? { id: note.id } : { row: { _k: row._k, n: row.n, p: row.p || '' }, work }), opId: op });
      close(); if (onDone) onDone(out.note);
    } catch (e) { busy = false; b.disabled = false; b.textContent = 'שמור'; showErr(e.message || 'השמירה נכשלה'); if (!e.net) op = opId(); }
  };
  if (note) q('#mn-del').onclick = async () => {
    if (busy) return;
    if (q('#mn-del').dataset.sure !== '1') { q('#mn-del').dataset.sure = '1'; q('#mn-del').textContent = 'כן, למחוק'; return; }
    busy = true; try { await mnDelete(note.id); close(); if (onDone) onDone(null); } catch (e) { busy = false; showErr(e.message || 'המחיקה נכשלה'); }
  };
  setTimeout(() => { try { ta.focus({ preventScroll: true }); ta.setSelectionRange(ta.value.length, ta.value.length); } catch { /* */ } }, 50);
  return { close };
}
// מחיקה מהירה מהכרטיס (עם אישור)
export async function mnConfirmDelete(note, onDone) {
  if (!window.confirm('למחוק את הערת המנהל?\n\n' + String(note.text || '').slice(0, 200))) return;
  try { await mnDelete(note.id); if (onDone) onDone(); } catch (e) { window.alert('המחיקה נכשלה: ' + (e.message || '')); }
}
