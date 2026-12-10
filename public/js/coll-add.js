// ״➕ הוסף לקוח ל…״ (איסוף כללי, בעל התוכנה בלבד): חלון קטן — שם עם השלמה מהמאגר (או הקלדה חופשית), טלפון, סכום, שעה,
// כתובת, הערת מנהל (אדום בוהק אצל הגובה), רגילה / מיוחדת, והגובה של הכרטיסייה. נשמר בשרת בפעולה אחת (מזהה פעולה — לחיצה כפולה
// או ניתוק לא מוסיפים פעמיים). לקוח שכבר בגבייה של היום — בחירה: איחוד, גבייה נפרדת, העברה לגובה הזה, או ביטול.
import { mnCss } from './mnotes-ui.js';
import { normTime, collKey } from './calc.js';

const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = (n) => (Math.round((+n || 0) * 100) / 100).toLocaleString('he-IL', { maximumFractionDigits: 2 });
const num = (v) => { const x = parseFloat(String(v ?? '').replace(/[^\d.-]/g, '')); return isNaN(x) ? 0 : x; };
const uid = () => 'ad' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const CSS = `
.ad-dlg .ad-g{display:grid;grid-template-columns:1fr 1fr;gap:10px}
@media(max-width:420px){.ad-dlg .ad-g{grid-template-columns:1fr}}
.ad-dlg label.ad-f{display:flex;flex-direction:column;gap:4px;font-size:14px;font-weight:700;color:#333;position:relative}
.ad-dlg label.ad-f.ad-w{grid-column:1/-1}
.ad-dlg input.ad-in,.ad-dlg select.ad-in{font:inherit;font-size:16px;padding:9px 10px;border:1.5px solid #c9c2b4;border-radius:10px;background:#fff;color:#111;min-height:44px;box-sizing:border-box;width:100%}
.ad-dlg .ad-c{display:flex;align-items:center;gap:8px;flex-wrap:wrap;background:#eef3fb;border:1px solid #c9d6ec;border-radius:10px;padding:8px 10px;font-size:15px;margin-bottom:10px}
.ad-dlg .ad-c b{font-size:17px}
.ad-dlg .ad-sug{position:absolute;inset-inline:0;top:100%;z-index:5;background:#fff;border:1px solid #c9c2b4;border-radius:10px;box-shadow:0 8px 20px rgba(0,0,0,.15);max-height:240px;overflow:auto}
.ad-dlg .ad-sug button{display:block;width:100%;text-align:right;font:inherit;font-size:15px;padding:9px 10px;border:0;border-bottom:1px solid #eee;background:#fff;cursor:pointer}
.ad-dlg .ad-sug button small{display:block;color:#666;font-weight:400}
.ad-dlg textarea.ad-mn{width:100%;box-sizing:border-box;min-height:70px;font:inherit;font-size:17px;font-weight:800;color:#FF0000;border:2px solid #FF0000;background:#FFF1F1;border-radius:12px;padding:8px 10px;direction:rtl}
.ad-dlg .ad-tp{display:flex;gap:16px;align-items:center;font-size:16px;margin-top:4px}.ad-dlg .ad-tp input{width:20px;height:20px}
.ad-dlg .ad-ok{margin-top:10px;background:#eaf6ee;color:#1e5e34;border:1px solid #b9dcc4;border-radius:10px;padding:8px 10px;font-weight:700}
.ad-dlg .ad-dup{margin-top:10px;background:#fff6e5;border:2px solid #e0a100;border-radius:12px;padding:10px}
.ad-dlg .ad-dup b{color:#7a4b00}
.ad-dlg .ad-dr{display:flex;flex-direction:column;gap:6px;border-top:1px solid #f0d8a0;padding-top:8px;margin-top:8px}
.ad-dlg .ad-dup button{font:inherit;font-size:15px;font-weight:700;border-radius:10px;padding:8px 12px;min-height:42px;border:1.5px solid #1d3a6b;background:#fff;color:#1d3a6b;cursor:pointer}
.ad-dlg .ad-dup button:disabled{opacity:.5}
.ad-dlg .mn-row .ad-more{background:#fff;color:#1d3a6b}
`;
let cssDone = false;
const css = () => { mnCss(); if (cssDone) return; cssDone = true; const s = document.createElement('style'); s.textContent = CSS; document.head.appendChild(s); };

// work: מזהה רשימת הגבייה; colls: הגובים לבחירה; c: הגובה של הכרטיסייה; onAdded(result) אחרי כל שמירה
export function addOpen({ work, date, c = '', colls = [], dmy = (x) => x, onAdded }) {
  css();
  const bg = document.createElement('div'); bg.className = 'mn-bg';
  const opts = (cur) => `<option value="">— בחר גובה —</option>` + colls.map(x => `<option value="${esc(x)}"${collKey(x) === collKey(cur) ? ' selected' : ''}>${esc(x)}</option>`).join('');
  bg.innerHTML = `<div class="mn-dlg ad-dlg" role="dialog" aria-modal="true" aria-labelledby="ad-tt">
    <h2 id="ad-tt">➕ הוספת לקוח לגבייה</h2><div class="mn-sub">איסוף של ${esc(dmy(date))}</div>
    <div class="ad-c">גובה: <b id="ad-cn">${esc(c || '—')}</b><select class="ad-in" id="ad-c" aria-label="גובה" style="width:auto;min-height:36px;padding:4px 8px;font-size:14px">${opts(c)}</select></div>
    <form id="ad-f" novalidate autocomplete="off"><div class="ad-g">
      <label class="ad-f ad-w">שם הלקוח <span style="color:#c00">*</span><input class="ad-in" id="ad-n" autocomplete="off" placeholder="הקלד שם — או בחר מהמאגר" aria-autocomplete="list"><div class="ad-sug" id="ad-sug" hidden role="listbox"></div></label>
      <label class="ad-f">טלפון<input class="ad-in" id="ad-p" type="tel" inputmode="tel"></label>
      <label class="ad-f">סכום לגבייה (₪) <span style="color:#c00">*</span><input class="ad-in" id="ad-a" inputmode="decimal" placeholder="למשל 500"></label>
      <label class="ad-f">שעת גבייה<input class="ad-in" id="ad-t" inputmode="numeric" maxlength="5" placeholder="למשל 16:00"></label>
      <label class="ad-f">כתובת<input class="ad-in" id="ad-addr"></label>
      <div class="ad-f ad-w" style="font-weight:700">סוג גבייה<div class="ad-tp" role="radiogroup"><label><input type="radio" name="ad-sp" value="0" checked> רגילה</label><label><input type="radio" name="ad-sp" value="1"> מיוחדת</label></div></div>
      <label class="ad-f ad-w">הערת מנהל (תופיע באדום אצל הגובה)<textarea class="ad-mn" id="ad-mn" rows="2" maxlength="2000" placeholder="לא חובה"></textarea></label>
    </div></form>
    <div class="mn-err" id="ad-err" role="alert" hidden></div><div class="ad-ok" id="ad-done" role="status" hidden></div><div id="ad-dupbox"></div>
    <div class="mn-row"><button type="button" class="mn-save" id="ad-save">שמור והוסף לגבייה</button><button type="button" class="ad-more" id="ad-more">שמור והוסף לקוח נוסף</button><button type="button" id="ad-cancel">ביטול</button></div></div>`;
  document.body.appendChild(bg);
  const q = (s) => bg.querySelector(s), y = window.scrollY;
  const close = () => { bg.remove(); document.removeEventListener('keydown', onKey); window.scrollTo(0, y); };
  const onKey = (e) => { if (e.key === 'Escape') { if (!q('#ad-sug').hidden) q('#ad-sug').hidden = true; else close(); } };
  document.addEventListener('keydown', onKey);
  const showErr = (m) => { q('#ad-err').hidden = !m; q('#ad-err').textContent = m || ''; };
  q('#ad-c').onchange = () => { q('#ad-cn').textContent = q('#ad-c').value || '—'; showErr(''); };
  q('#ad-cancel').onclick = close;
  bg.addEventListener('click', (e) => { if (e.target === bg) close(); });
  q('#ad-t').addEventListener('input', (e) => { const d = e.target.value.replace(/\D/g, ''); if (/^\d{3,4}$/.test(d) && !e.target.value.includes(':')) e.target.value = d.length === 3 ? d[0] + ':' + d.slice(1) : d.slice(0, 2) + ':' + d.slice(2); });
  ['#ad-n', '#ad-a'].forEach(s => q(s).addEventListener('input', () => { if (!q('#ad-err').hidden) showErr(''); }));
  // השלמה מהמאגר: שם או טלפון (אותו חיפוש של ״כרטיס לקוח״). אפשר גם להקליד לקוח חדש
  let qt, found = [];
  q('#ad-n').addEventListener('input', () => {
    clearTimeout(qt); const v = q('#ad-n').value.trim(), box = q('#ad-sug'); showErr('');
    if (v.length < 2) { box.hidden = true; return; }
    qt = setTimeout(async () => {
      try { const r = await fetch('/api/search?q=' + encodeURIComponent(v), { credentials: 'same-origin' }); found = r.ok ? (await r.json()).slice(0, 6) : []; } catch { found = []; }
      if (q('#ad-n').value.trim() !== v) return;
      box.hidden = !found.length; box.innerHTML = found.map((x, i) => `<button type="button" role="option" data-pick="${i}">${esc(x.name)}<small>${esc((x.phones || []).join(' · ') || 'אין טלפון')}${(x.collectors || []).length ? ' · ' + esc(x.collectors.join(', ')) : ''}</small></button>`).join('');
    }, 200);
  });
  q('#ad-sug').addEventListener('click', (e) => { const b = e.target.closest('[data-pick]'); if (!b) return; const x = found[+b.dataset.pick]; q('#ad-n').value = x.name; if ((x.phones || [])[0] && !q('#ad-p').value) q('#ad-p').value = x.phones[0]; q('#ad-sug').hidden = true; q('#ad-a').focus(); });
  q('#ad-n').addEventListener('blur', () => setTimeout(() => { q('#ad-sug').hidden = true; }, 200));

  let busy = false, op = uid();
  const val = (id) => q('#' + id).value.trim();
  const body0 = () => ({ c: q('#ad-c').value, n: val('ad-n').replace(/\s+/g, ' '), a: val('ad-a'), p: val('ad-p'), t: val('ad-t'), addr: val('ad-addr'), sp: (bg.querySelector('input[name=ad-sp]:checked') || {}).value === '1' ? 1 : 0, ...(val('ad-mn') ? { mn: { text: q('#ad-mn').value, dur: 'today' } } : {}) });
  const reset = (msg) => { ['ad-n', 'ad-p', 'ad-a', 'ad-t', 'ad-addr', 'ad-mn'].forEach(id => { q('#' + id).value = ''; }); q('input[name=ad-sp][value="0"]').checked = true; q('#ad-dupbox').innerHTML = ''; showErr(''); q('#ad-done').hidden = false; q('#ad-done').textContent = msg; op = uid(); q('#ad-n').focus(); };
  const setBusy = (on) => { busy = on; ['#ad-save', '#ad-more'].forEach(s => { q(s).disabled = on; }); q('#ad-save').textContent = on ? 'שומר…' : 'שמור והוסף לגבייה'; };
  async function send(more, extra = {}) {
    if (busy) return;
    const b = { ...body0(), ...extra }; q('#ad-done').hidden = true;
    const err = !b.c ? 'בחר גובה' : !b.n ? 'כתוב את שם הלקוח' : !(num(b.a) > 0) ? 'כתוב סכום לגבייה, למשל 500' : b.t && !normTime(b.t) ? 'כתוב שעה בפורמט 24 שעות, למשל 16:00' : '';
    if (err) { showErr(err); q(!b.c ? '#ad-c' : !b.n ? '#ad-n' : !(num(b.a) > 0) ? '#ad-a' : '#ad-t').focus(); return; }
    setBusy(true); showErr('');
    let r, j = {};
    try { r = await fetch('/api/accounts/' + encodeURIComponent(work) + '/add-entry', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...b, opId: op }) }); j = await r.json().catch(() => ({})); }
    catch { setBusy(false); showErr('אין חיבור לשרת — הלקוח לא נוסף. הפרטים נשמרו בחלון; לחץ שוב — לא יירשם פעמיים.'); return; }
    setBusy(false);
    if (r.status === 409 && Array.isArray(j.dup)) return dupPanel(j.dup, b, more);
    if (!r.ok) { showErr(j.error || 'הלקוח לא נוסף'); if (r.status !== 401 && r.status !== 403) op = uid(); return; }
    const E = j.entry || {}, how = j.mode === 'merge' ? `אוחד עם הגבייה של ${E.c}: עכשיו ${fmt(E.a)} ₪` : j.mode === 'move' ? `הגבייה הועברה ל${E.c}` : `${E.n} נוסף לגבייה של ${E.c} · ${fmt(E.a)} ₪`;
    if (onAdded) onAdded(j);
    if (more) reset('✓ ' + how + ' — אפשר להוסיף לקוח נוסף'); else close();
  }
  function dupPanel(list, b, more) {
    const box = q('#ad-dupbox');
    box.innerHTML = `<div class="ad-dup" role="alert"><b>⚠️ ${esc(b.n)} כבר בגבייה של היום</b>${list.map(e => `<div class="ad-dr"><span>אצל <b>${esc(e.c || 'ללא גובה')}</b> · ${fmt(e.a)} ₪${e.t ? ' · ' + esc(e.t) : ''}${e.got > 0 ? ` · נאסף ${fmt(e.got)} ₪` : ' · טרם נאסף'}${e.sp ? ' · מיוחדת' : ''}</span>
      <button type="button" data-dm="${esc(e._k)}">איחוד עם הגבייה הקיימת (${fmt(e.a)} + ${fmt(num(b.a))} = ${fmt(e.a + num(b.a))} ₪)</button>
      <button type="button" data-dv="${esc(e._k)}"${e.got > 0 || collKey(e.c) === collKey(b.c) ? ' disabled' : ''}>העברת הגבייה הקיימת ל${esc(b.c)}${e.got > 0 ? ' (כבר נאסף בה כסף)' : collKey(e.c) === collKey(b.c) ? ' (כבר אצלו)' : ''}</button></div>`).join('')}
      <div class="ad-dr"><button type="button" data-ds>הוספת גבייה נפרדת ל${esc(b.c)} (${fmt(num(b.a))} ₪)</button><button type="button" data-dx>ביטול הפעולה</button></div></div>`;
    box.onclick = (e) => {
      const t = e.target.closest('button'); if (!t || t.disabled) return;
      if (t.hasAttribute('data-dx')) { box.innerHTML = ''; return; }
      if (t.hasAttribute('data-ds')) return send(more, { dup: 'separate' });
      if (t.dataset.dm) return send(more, { dup: 'merge', key: t.dataset.dm });
      if (t.dataset.dv) return send(more, { dup: 'move', key: t.dataset.dv });
    };
    box.scrollIntoView({ block: 'nearest' });
  }
  q('#ad-save').onclick = () => send(false);
  q('#ad-more').onclick = () => send(true);
  q('#ad-f').addEventListener('submit', (e) => { e.preventDefault(); send(false); });
  setTimeout(() => { try { q(c ? '#ad-n' : '#ad-c').focus({ preventScroll: true }); } catch { /* */ } }, 50);
  return { close };
}
