// ״ניהול גובים בדף היומי״ (איסוף כללי, בעל התוכנה בלבד): אילו גובים מופיעים בדף, הוספה, הסרה (להיום / קבועה), הסתרה והחזרה,
// וסדר בגרירה (או בחצים). ותפריט ⋮ לכל כרטיסייה: הסרה, הסתרה להיום, העברת כל הלקוחות שטרם נגבו לגובה אחר, ושינוי מיקום.
// הכול נשמר בשרת (settings/coll_page) ומסתנכרן לכל המכשירים. ההגדרה משנה רק את התצוגה — אף שורה, גבייה או הוצאה לא נמחקת.
import { mnCss } from './mnotes-ui.js';
import { collKey } from './calc.js';

const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = (n) => (Math.round((+n || 0) * 100) / 100).toLocaleString('he-IL', { maximumFractionDigits: 2 });
const pl = (n, one, many) => n === 1 ? one : n + ' ' + many;
const uid = () => 'cg' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const CSS = `
.cg-dlg .cg-l{list-style:none;margin:8px 0;padding:0;display:flex;flex-direction:column;gap:6px}
.cg-dlg .cg-i{display:flex;align-items:center;gap:6px;background:#fff;border:1.5px solid #d8d2c4;border-radius:12px;padding:6px 8px;touch-action:auto}
.cg-dlg .cg-i.off{background:#f3f1ec;color:#777}
.cg-dlg .cg-i.drag{box-shadow:0 8px 22px rgba(0,0,0,.22);border-color:#1d3a6b;position:relative;z-index:3}
.cg-dlg .cg-h{cursor:grab;font-size:22px;line-height:1;padding:6px 8px;color:#555;touch-action:none;user-select:none;-webkit-user-select:none}
.cg-dlg .cg-n{flex:1;font-weight:800;font-size:16px}.cg-dlg .cg-n small{display:block;font-weight:600;font-size:12.5px;color:#8a5a00}
.cg-dlg .cg-i button,.cg-dlg .cg-add button,.cg-mv button{font:inherit;font-size:14px;font-weight:700;border-radius:9px;padding:6px 9px;min-height:38px;border:1.5px solid #1d3a6b;background:#fff;color:#1d3a6b;cursor:pointer}
.cg-dlg .cg-i button{white-space:nowrap;font-size:13.5px;padding:6px 7px}.cg-dlg .cg-i button.ar{min-width:36px;padding:4px}.cg-dlg .cg-i{flex-wrap:wrap}
.cg-dlg .cg-i button:disabled{opacity:.35}
.cg-dlg .cg-add{display:flex;gap:8px;align-items:center;margin-top:8px}.cg-dlg .cg-add select{flex:1;font:inherit;font-size:16px;padding:8px;border:1.5px solid #c9c2b4;border-radius:10px;min-height:42px}
.cg-dlg .cg-h3{margin:14px 0 4px;font-size:15px}
.cg-dlg .cg-warn{background:#fff6e5;border:2px solid #e0a100;border-radius:12px;padding:10px;margin:8px 0;font-size:15px}
.cg-dlg .cg-warn b{color:#7a4b00}
.cg-dlg .cg-opt{display:flex;flex-direction:column;gap:8px;margin-top:10px}
.cg-dlg .cg-opt label{display:flex;gap:8px;align-items:center;font-size:15.5px}.cg-dlg .cg-opt input[type=radio]{width:20px;height:20px}
.cg-dlg select.cg-to{font:inherit;font-size:16px;padding:8px;border:1.5px solid #c9c2b4;border-radius:10px;min-height:42px;width:100%}
.cp-kb{background:transparent;border:0;color:inherit;font-size:24px;line-height:1;padding:2px 10px;cursor:pointer;border-radius:8px;min-height:40px;min-width:40px}
.cp-kb:focus-visible{outline:2px solid #fff}
.cp-bh .cp-bt{display:flex;align-items:center;justify-content:space-between;gap:8px}
.cp-cm{display:flex;flex-direction:column;gap:6px;background:#fff;border:1.5px solid #1d3a6b;border-radius:12px;padding:8px;margin:6px 0 10px;box-shadow:0 8px 20px rgba(0,0,0,.12)}
.cp-cm button{font:inherit;font-size:15.5px;font-weight:700;text-align:right;border:1px solid #d8d2c4;background:#fff;color:#1d2a3a;border-radius:10px;padding:9px 12px;min-height:44px;cursor:pointer}
.cp-cm .cp-cmr{display:flex;gap:6px}.cp-cm .cp-cmr button{flex:1;text-align:center}
.cp-cfgtag{display:block;margin-top:4px;font-size:13px;color:#ffe2a0}
.cp-mng{font-weight:700}
`;
let cssDone = false;
export const cfgCss = () => css();
const css = () => { mnCss(); if (cssDone) return; cssDone = true; const s = document.createElement('style'); s.textContent = CSS; document.head.appendChild(s); };

export async function cfgPost(body) {
  let r, j = {};
  try { r = await fetch('/api/coll-page/cfg', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ opId: uid(), ...body }) }); j = await r.json().catch(() => ({})); }
  catch { throw new Error('אין חיבור — השינוי לא נשמר. נסה שוב כשיש קליטה.'); }
  if (!r.ok) throw new Error(j.error || 'השינוי לא נשמר');
  return j;
}
export async function cfgLoad(date) {
  const r = await fetch('/api/coll-page/cfg?date=' + encodeURIComponent(date), { cache: 'no-store', credentials: 'same-origin' });
  if (!r.ok) return null; return r.json();
}
function modal(html) {
  css();
  const bg = document.createElement('div'); bg.className = 'mn-bg'; bg.innerHTML = `<div class="mn-dlg cg-dlg" role="dialog" aria-modal="true">${html}</div>`;
  document.body.appendChild(bg);
  const y = window.scrollY, q = (s) => bg.querySelector(s);
  const onKey = (e) => { if (e.key === 'Escape') close(); };
  const close = () => { bg.remove(); document.removeEventListener('keydown', onKey); window.scrollTo(0, y); };
  document.addEventListener('keydown', onKey); bg.addEventListener('click', (e) => { if (e.target === bg) close(); });
  const err = (m) => { const x = q('.mn-err'); if (x) { x.hidden = !m; x.textContent = m || ''; } };
  return { bg, q, close, err };
}

// מה יש לגובה היום (מהכרטיסייה): לקוחות שטרם נגבו, גביות שבוצעו, הוצאות
export const dayStats = (B) => ({ open: B ? B.es.filter(e => B.leftOf(e) > 0.004) : [], left: B ? B.left : 0, gotN: B ? B.es.filter(e => B.gotOf(e) > 0).length : 0, got: B ? B.got : 0, xN: B ? B.x.length : 0, xp: B ? B.xp : 0 });

// חלון הניהול: הרשימה שבדף (גרירה / חצים, הסתרה להיום, הסרה), והוספת גובה קיים
export function manageOpen({ cfg, date, dmy = (x) => x, groupOf, onChange, onAskRemove }) {
  let C = { ...cfg };
  const M = modal(`<h2>⚙ ניהול גובים בדף היומי</h2><div class="mn-sub">${esc(dmy(date))} · השינויים נשמרים מיד ומופיעים בכל המכשירים</div>
    <div class="small" style="margin-top:6px">גרור את ☰ (או השתמש בחצים) כדי לשנות את הסדר. ״הסתר היום״ — רק לתאריך הזה. ״הסר מהדף״ — עד שתוסיף אותו שוב.</div>
    <ul class="cg-l" id="cg-l"></ul>
    <h3 class="cg-h3">הוסף גובה קיים לדף</h3><div class="cg-add"><select id="cg-add" aria-label="גובה להוספה"></select><button type="button" id="cg-addb">הוסף</button></div>
    <div class="mn-err" role="alert" hidden></div>
    <div class="mn-row"><button type="button" class="mn-save" id="cg-close">סגור</button></div>`);
  const hid = () => new Set(C.hidden || []);
  const draw = () => {
    const H = hid();
    M.q('#cg-l').innerHTML = C.list.map((c, i) => { const h = H.has(collKey(c)), B = groupOf(c), has = B && (B.es.length || B.x.length);
      return `<li class="cg-i${h ? ' off' : ''}" data-c="${esc(c)}"><span class="cg-h" aria-hidden="true" title="גרור">☰</span><span class="cg-n">${esc(c)}${h ? `<small>מוסתר היום${has ? ' — מוצג בכל זאת כי יש בו לקוחות או הוצאות' : ''}</small>` : ''}</span>
        <button type="button" class="ar" data-mv="up" ${i ? '' : 'disabled'} aria-label="הזז למעלה את ${esc(c)}">▲</button><button type="button" class="ar" data-mv="down" ${i < C.list.length - 1 ? '' : 'disabled'} aria-label="הזז למטה את ${esc(c)}">▼</button>
        <button type="button" data-hide="${h ? 0 : 1}">${h ? 'החזר להיום' : 'הסתר היום'}</button><button type="button" data-rm>הסר מהדף</button></li>`; }).join('') || '<li class="small muted">אין גובים בדף. הוסף גובה מהרשימה למטה.</li>';
    const inL = new Set(C.list.map(collKey)), rest = (C.all || []).filter(c => !inL.has(collKey(c)));
    M.q('#cg-add').innerHTML = rest.length ? '<option value="">— בחר גובה —</option>' + rest.map(c => `<option value="${esc(c)}">${esc(c)}</option>`).join('') : '<option value="">כל הגובים כבר בדף</option>';
  };
  const run = async (body) => { M.err(''); try { const j = await cfgPost({ date, ...body }); C = { ...C, list: j.list, hidden: j.hidden }; draw(); onChange && onChange(C); } catch (e) { M.err(e.message); } };
  M.q('#cg-close').onclick = M.close;
  M.q('#cg-addb').onclick = () => { const c = M.q('#cg-add').value; if (!c) return M.err('בחר גובה מהרשימה'); run({ op: 'add', c }); };
  M.q('#cg-l').addEventListener('click', (e) => {
    const li = e.target.closest('.cg-i'); if (!li) return; const c = li.dataset.c;
    const mv = e.target.closest('[data-mv]'); if (mv) return run({ op: 'move', c, dir: mv.dataset.mv });
    const hd = e.target.closest('[data-hide]'); if (hd) { if (hd.dataset.hide === '1') return onAskRemove(c, 'hide', (C2) => { C = { ...C, ...C2 }; draw(); }); return run({ op: 'unhide', c }); }
    if (e.target.closest('[data-rm]')) return onAskRemove(c, 'remove', (C2) => { C = { ...C, ...C2 }; draw(); });
  });
  // גרירה (אצבע או עכבר) על ☰: הפריט זז ברשימה, ובשחרור נשמר הסדר החדש
  let D = null;
  M.q('#cg-l').addEventListener('pointerdown', (e) => {
    const h = e.target.closest('.cg-h'); if (!h) return; const li = h.closest('.cg-i'); e.preventDefault();
    D = { li, id: e.pointerId, y0: e.clientY, moved: false }; li.classList.add('drag'); try { h.setPointerCapture(e.pointerId); } catch { /* */ }
  });
  M.q('#cg-l').addEventListener('pointermove', (e) => {
    if (!D || e.pointerId !== D.id) return; e.preventDefault();
    const L = M.q('#cg-l'), items = [...L.querySelectorAll('.cg-i')].filter(x => x !== D.li);
    const after = items.find(x => { const r = x.getBoundingClientRect(); return e.clientY < r.top + r.height / 2; });
    if (after) { if (after !== D.li.nextSibling) { L.insertBefore(D.li, after); D.moved = true; } } else if (L.lastElementChild !== D.li) { L.appendChild(D.li); D.moved = true; }
  });
  const end = (e) => { if (!D || e.pointerId !== D.id) return; const d = D; D = null; d.li.classList.remove('drag');
    if (d.moved) { const list = [...M.q('#cg-l').querySelectorAll('.cg-i')].map(x => x.dataset.c); run({ op: 'order', list }); } };
  M.q('#cg-l').addEventListener('pointerup', end); M.q('#cg-l').addEventListener('pointercancel', end);
  draw();
  return M;
}

// הסרה / הסתרה של גובה: אם יש לו היום לקוחות, גביות או הוצאות — התראה, ואפשרות להעביר קודם את מי שטרם נגבה לגובה אחר
export function removeOpen({ c, mode, B, cfg, date, work, onDone }) {
  const st = dayStats(B), others = (cfg.all || []).filter(x => collKey(x) !== collKey(c));
  const has = st.open.length || st.gotN || st.xN;
  const doIt = async (M, how) => {
    M.err(''); const btns = M.bg.querySelectorAll('button'); btns.forEach(b => { b.disabled = true; });
    try {
      let moved = null;
      if (how === 'move') { const to = M.q('#cg-to').value; if (!to) { btns.forEach(b => { b.disabled = false; }); return M.err('בחר לאיזה גובה להעביר'); } moved = await moveAll({ work, from: c, to }); }
      const op = mode === 'hide' ? 'hide' : (M.q('input[name=cg-when]:checked') || {}).value === 'today' ? 'hide' : 'remove';
      const j = await cfgPost({ op, c, date });
      M.close(); onDone && onDone({ list: j.list, hidden: j.hidden }, moved, op);
    } catch (e) { btns.forEach(b => { b.disabled = false; }); M.err(e.message); }
  };
  const M = modal(`<h2>${mode === 'hide' ? 'הסתרת' : 'הסרת'} ${esc(c)} מדף הגבייה היומי</h2>
    ${mode === 'remove' ? `<div class="cg-opt" role="radiogroup" aria-label="לכמה זמן"><label><input type="radio" name="cg-when" value="today"> להיום בלבד</label><label><input type="radio" name="cg-when" value="perm" checked> קבוע — גם בימים הבאים (עד שתוסיף אותו שוב)</label></div>` : '<div class="mn-sub">להיום בלבד. מחר הגובה יחזור לדף.</div>'}
    ${has ? `<div class="cg-warn" role="alert"><b>שים לב — ל${esc(c)} יש היום:</b><br>
      ${st.open.length ? `• ${pl(st.open.length, 'לקוח אחד שטרם נגבה', 'לקוחות שטרם נגבו')} (${fmt(st.left)} ₪)<br>` : ''}${st.gotN ? `• ${pl(st.gotN, 'גבייה אחת שבוצעה', 'גביות שבוצעו')} (${fmt(st.got)} ₪)<br>` : ''}${st.xN ? `• ${pl(st.xN, 'הוצאה אחת', 'הוצאות')} (${fmt(st.xp)} ₪)<br>` : ''}
      ${st.gotN || st.xN ? 'הגביות וההוצאות שכבר בוצעו נשארות אצלו בדיוק כמו שהן, והכרטיסייה שלו תמשיך להופיע היום כדי שהסכומים בדף יישארו מדויקים.' : ''}</div>
      ${st.open.length ? `<label class="small" style="display:block;font-weight:700">${st.open.length === 1 ? 'להעביר את הלקוח שטרם נגבה ל:' : `להעביר את ${st.open.length} הלקוחות שטרם נגבו ל:`}<select class="cg-to" id="cg-to"><option value="">— בחר גובה —</option>${others.map(x => `<option value="${esc(x)}">${esc(x)}</option>`).join('')}</select></label>` : ''}` : `<div class="mn-sub" style="margin-top:8px">אין ל${esc(c)} היום לקוחות, גביות או הוצאות.</div>`}
    <div class="small muted" style="margin-top:8px">הגובה לא נמחק מהתוכנה, ושום נתון או היסטוריה לא נמחקים.</div>
    <div class="mn-err" role="alert" hidden></div>
    <div class="mn-row">${st.open.length ? `<button type="button" class="mn-save" id="cg-mvgo">העבר ו${mode === 'hide' ? 'הסתר' : 'הסר'}</button><button type="button" id="cg-go">${mode === 'hide' ? 'הסתר' : 'הסר'} בלי להעביר</button>` : `<button type="button" class="mn-save" id="cg-go">${mode === 'hide' ? 'הסתר להיום' : 'הסר מהדף'}</button>`}<button type="button" id="cg-x">ביטול</button></div>`);
  M.q('#cg-x').onclick = M.close;
  M.q('#cg-go').onclick = () => doIt(M, 'plain');
  if (M.q('#cg-mvgo')) M.q('#cg-mvgo').onclick = () => doIt(M, 'move');
  return M;
}

// ״העבר את כל הלקוחות לגובה אחר״ — רק מי שטרם נגבה; גביות שבוצעו והוצאות נשארות אצל הגובה
export async function moveAll({ work, from, to, opId }) {
  let r, j = {};
  try { r = await fetch('/api/accounts/' + encodeURIComponent(work) + '/move-all', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ from, to, opId: opId || uid() }) }); j = await r.json().catch(() => ({})); }
  catch { throw new Error('אין חיבור — הלקוחות לא הועברו. נסה שוב כשיש קליטה.'); }
  if (!r.ok) throw new Error(j.error || 'ההעברה לא נשמרה');
  return j;
}
export function moveAllOpen({ c, B, cfg, work, onDone }) {
  const st = dayStats(B), others = (cfg.all || []).filter(x => collKey(x) !== collKey(c)), op = uid();
  const M = modal(`<h2>העברת הלקוחות של ${esc(c)} לגובה אחר</h2>
    ${st.open.length ? `<div class="mn-sub">${st.open.length === 1 ? 'לקוח אחד שטרם נגבה' : st.open.length + ' לקוחות שטרם נגבו'} (${fmt(st.left)} ₪) ${st.open.length === 1 ? 'יעבור' : 'יעברו'} לגובה שתבחר.${st.gotN ? ` ${st.gotN === 1 ? 'גבייה אחת שכבר בוצעה' : st.gotN + ' גביות שכבר בוצעו'} (${fmt(st.got)} ₪) ${st.gotN === 1 ? 'נשארת' : 'נשארות'} אצל ${esc(c)}.` : ''}${st.xN ? ' ההוצאות נשארות אצלו.' : ''}</div>
      <label class="small" style="display:block;font-weight:700;margin-top:10px">לגובה:<select class="cg-to" id="cg-to"><option value="">— בחר גובה —</option>${others.map(x => `<option value="${esc(x)}">${esc(x)}</option>`).join('')}</select></label>` : `<div class="mn-sub">אין ל${esc(c)} היום לקוחות שטרם נגבו.</div>`}
    <div class="mn-err" role="alert" hidden></div>
    <div class="mn-row">${st.open.length ? '<button type="button" class="mn-save" id="cg-go">העבר</button>' : ''}<button type="button" id="cg-x">${st.open.length ? 'ביטול' : 'סגור'}</button></div>`);
  M.q('#cg-x').onclick = M.close;
  if (M.q('#cg-go')) M.q('#cg-go').onclick = async () => {
    const to = M.q('#cg-to').value; if (!to) return M.err('בחר לאיזה גובה להעביר');
    M.q('#cg-go').disabled = true; M.err('');
    try { const j = await moveAll({ work, from: c, to, opId: op }); M.close(); onDone && onDone(j, to); } catch (e) { M.q('#cg-go').disabled = false; M.err(e.message); }
  };
  return M;
}
