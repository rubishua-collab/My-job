// ״לטיפול״ — מסך אחד לסגירת היום: עדכוני גובים שטרם נבדקו (כולל ״נערך שוב אחרי בדקתי״), בקשות פתוחות,
// תשלומים חלקיים / עודפים, לא נאסף / לא ענו, שורות בלי גובה, סיכום לכל גובה, ופעולות שעדיין לא נשמרו במכשיר.
// כל פריט פותח את הרשומה המדויקת (#/acc/<רשימה>?hl=<שורה>). תוספת בלבד — שום מסך קיים לא הוסר או הוסתר.
import { get, save, pendingOps } from '../api.js';
import { $$, esc, money, dmy, weekday, todayISO, toast } from '../ui.js';
import { route, more, todayPanel } from '../registry.js';

const KIND = { xreq: 'בקשת תיקון הוצאה', xdel: 'בקשת מחיקת הוצאה', delreq: 'בקשת מחיקה מהיום', over: 'נגבה יותר', exp: 'הוצאה', mark: 'נאסף', unmark: 'ביטול ״נאסף״', partial: 'נגבה חלקית', time: 'שינוי שעה', req: 'בקשה לשינוי סכום' };
const PENDING = new Set(['req', 'delreq', 'xreq', 'xdel']);
const CSS = `.td-sec{margin-top:10px}.td-sec h2{display:flex;align-items:center;gap:8px}.td-n{display:inline-block;min-width:24px;text-align:center;background:#c62828;color:#fff;border-radius:999px;padding:1px 8px;font-size:14px;font-weight:800}
.td-n.z{background:var(--ok-fg,#1e7a3c)}.td-i{display:flex;flex-wrap:wrap;align-items:center;gap:4px 10px;border:1px solid var(--line);border-radius:10px;padding:9px 11px;margin-top:6px;background:var(--surface);text-decoration:none;color:inherit;min-height:44px}
.td-i b{font-weight:700}.td-i .m{color:var(--muted);font-size:13.5px}.td-i .g{flex:1}.td-re{background:#fff3e0;border:1px solid #f0a040;color:#8a4b00;border-radius:6px;padding:1px 6px;font-size:12.5px;font-weight:700}
.td-pend{border-color:#e08a00;box-shadow:inset 4px 0 0 #e08a00}.td-new{border-color:#c62828;box-shadow:inset 4px 0 0 #c62828}
.td-tbl{width:100%;border-collapse:collapse;font-size:14px}.td-tbl th,.td-tbl td{padding:6px 4px;border-bottom:1px solid var(--line);text-align:start}.td-tbl td.n{text-align:end;white-space:nowrap}
.td-tbl td[data-l]{white-space:nowrap}
@media (max-width:600px){.td-tbl thead{display:none}.td-tbl tr{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:4px 8px;border-bottom:1px solid var(--line);padding:8px 0}
.td-tbl td{border:0;padding:0;text-align:start!important}.td-tbl td:first-child{grid-column:1/-1;font-weight:800;font-size:15.5px}.td-tbl td[data-l]::before{content:attr(data-l);display:block;font-size:12px;color:var(--muted);font-weight:500}}
.td-ok{color:var(--ok-fg,#1e7a3c);font-weight:700}.td-card .td-big{font-size:28px;font-weight:800}`;
let styled = false; const style = () => { if (styled) return; styled = true; const s = document.createElement('style'); s.textContent = CSS; document.head.appendChild(s); };
const rowHref = (w, k, ev) => `#/acc/${encodeURIComponent(w)}?hl=${encodeURIComponent(k)}${ev ? '&ev=' + ev : ''}`;
const queued = () => { try { return pendingOps().length; } catch { return 0; } };

function itemRow(x, extra) {
  return `<a class="td-i" href="${rowHref(x.work, x.key)}" data-td="${esc(x.key)}"><b>${esc(x.n)}</b><span class="m">${esc(x.c || 'ללא גובה')}${x.t ? ' · ' + esc(x.t) : ''}</span><span class="g"></span>${extra}</a>`;
}
function cevRow(x) {
  const pend = PENDING.has(x.kind) && x.status === 'pending';
  return `<div class="td-i ${pend ? 'td-pend' : 'td-new'}" data-cev="${x.id}"><a href="${rowHref(x.work, x.key, x.id)}" style="display:contents;color:inherit">
    <span class="num m">${esc(x.hh)}</span><b>${esc(x.n)}</b><span class="m">${esc(x.c)}</span>${x.reEdit ? `<span class="td-re" title="השורה כבר סומנה ״בדקתי״ ונערכה שוב">נערך שוב אחרי ״בדקתי״ (${esc(x.reEdit.hh)})</span>` : ''}
    <span class="g">${esc(KIND[x.kind] || x.kind)}${x.text ? ' — ' + esc(x.text) : ''}</span></a>
    ${pend ? '<span class="m">ממתין להחלטה בשורה</span>' : `<button class="btn sm" data-seen="${x.id}">בדקתי</button>`}</div>`;
}
function sec(id, title, n, body, hint) {
  return `<div class="card td-sec" id="td-${id}"><h2>${esc(title)} <span class="td-n${n ? '' : ' z'}">${n}</span></h2>${hint ? `<div class="small muted">${hint}</div>` : ''}${n ? body : '<div class="small td-ok">אין — הכל תקין ✓</div>'}</div>`;
}

async function renderTodo(view, args, q) {
  style();
  const date = (q && q.get('date')) || todayISO();
  view.innerHTML = '<div class="empty">טוען…</div>';
  let d; try { d = await get('/api/todo?date=' + encodeURIComponent(date)); } catch (e) { view.innerHTML = `<div class="empty">${esc(e.message || 'שגיאה')}</div>`; return; }
  const R = d.rows, nq = queued();
  const allLink = d.works.length ? `<a class="btn ghost" href="/coll.html?all=${encodeURIComponent(d.works.length === 1 ? d.works[0].id : 'today')}" target="_blank" rel="noopener">איסוף כללי</a>` : '';
  view.innerHTML = `<div class="band"><div class="grow"><div class="eyebrow">${esc(weekday(date))}</div><h1>לטיפול · ${dmy(date)}</h1></div>
    <input type="date" class="in" id="td-date" value="${esc(date)}" style="max-width:170px;background:rgba(255,255,255,.12);color:#fff;border-color:rgba(255,255,255,.3)"></div>
    ${!d.works.length ? '<div class="empty">אין רשימת איסוף ליום הזה.</div>' : ''}
    <div class="card"><div class="row sp"><div><b>${d.count ? `${d.count} פריטים דורשים טיפול` : 'אין פריטים פתוחים ✓'}</b><div class="small muted">כל פריט פותח את השורה המדויקת ברשימת האיסוף. כאן לא משנים סכומים — רק מגיעים למקום הנכון.</div></div>
      <div class="row" style="gap:6px">${d.works.map(w => `<a class="btn ghost" href="#/acc/${encodeURIComponent(w.id)}">פתח את ${esc(w.title)}</a>`).join('')}${allLink}</div></div></div>
    ${nq ? `<div class="note warn" id="td-q">${nq} פעולות שמורות במכשיר הזה וטרם נשלחו לשרת — הן יישלחו כשהחיבור יחזור. אל תסגור את היום לפני שיישלחו.</div>` : ''}
    ${sec('cev', 'עדכוני גובים שטרם נבדקו', d.cev.length, d.cev.map(cevRow).join(''), 'בקשות (סכום / מחיקה / הוצאה) מאשרים או דוחים בשורה עצמה. ״נערך שוב אחרי בדקתי״ — הגובה שינה שורה שכבר נבדקה.')}
    ${sec('partial', 'נגבה חלקית', R.partial.length, R.partial.map(x => itemRow(x, `<span>נגבה ${money(x.got)} מתוך ${money(x.a)} · חסר ${money(x.rest)}</span>`)).join(''))}
    ${sec('over', 'נגבה יותר מהמתוכנן', R.over.length, R.over.map(x => itemRow(x, `<span>נגבה ${money(x.got)} במקום ${money(x.a)} · עודף ${money(x.extra)}</span>`)).join(''))}
    ${sec('nocoll', 'שורות בלי גובה', R.noColl.length, R.noColl.map(x => itemRow(x, money(x.a))).join(''), 'שורה בלי גובה לא מופיעה בדף של אף גובה.')}
    ${sec('not', 'לא נאסף / לא ענו', R.notGot.length + R.noAns.length, [...R.notGot.map(x => itemRow(x, `<span>לא נאסף · ${money(x.a)}</span>`)), ...R.noAns.map(x => itemRow(x, `<span>לא ענו · ${money(x.a)}</span>`))].join(''))}
    <div class="card td-sec" id="td-colls"><h2>סיכום לכל גובה</h2><div class="small muted">נטו למסירה = נאסף בפועל פחות הוצאות (אותו חישוב כמו בדף ״איסוף כללי״). פתוחים = שורות שעדיין לא ״נאסף״.</div>
      ${d.colls.length ? `<div style="overflow:auto"><table class="td-tbl"><thead><tr><th>גובה</th><th>צפוי</th><th>נאסף</th><th>נשאר</th><th>הוצאות</th><th>נטו למסירה</th><th>פתוחים</th></tr></thead><tbody>
      ${d.colls.map(G => `<tr data-coll="${esc(G.c)}"><td>${esc(G.c)}</td><td class="n" data-l="צפוי">${money(G.exp)}</td><td class="n" data-l="נאסף">${money(G.got)}</td><td class="n" data-l="נשאר">${money(G.left)}</td><td class="n" data-l="הוצאות">${money(G.xp)}</td><td class="n" data-l="נטו למסירה"><b>${money(G.net)}</b></td><td class="n" data-l="פתוחים">${G.open}</td></tr>`).join('')}
      <tr data-coll="__total"><td><b>סה״כ</b></td><td class="n" data-l="צפוי"><b>${money(d.total.exp)}</b></td><td class="n" data-l="נאסף"><b>${money(d.total.got)}</b></td><td class="n" data-l="נשאר"><b>${money(d.total.left)}</b></td><td class="n" data-l="הוצאות"><b>${money(d.total.xp)}</b></td><td class="n" data-l="נטו למסירה"><b>${money(d.total.net)}</b></td><td class="n" data-l="פתוחים"><b>${d.total.n - d.total.nGot}</b></td></tr>
      </tbody></table></div>` : '<div class="empty small">אין שורות</div>'}</div>`;
  view.querySelector('#td-date').onchange = (e) => { location.hash = '#/todo?date=' + e.target.value; };
  $$('[data-seen]', view).forEach(b => b.onclick = async (e) => {
    e.preventDefault(); b.disabled = true;
    try { await save('POST', `/api/cev/${b.dataset.seen}/seen`, {}, { label: 'בדקתי' }); toast('סומן ״בדקתי״'); renderTodo(view, args, q); } catch (er) { b.disabled = false; toast(er.message || 'שגיאה'); }
  });
}

route('todo', renderTodo);
more({ href: '#/todo', label: 'לטיפול — מה פתוח לסגירת היום', can: A => A.can.finance, order: 1 });
todayPanel((d, A) => {
  if (!A.can.finance) return '';
  style();
  setTimeout(async () => {
    const el = document.getElementById('td-today'); if (!el || el.dataset.done) return; el.dataset.done = '1';
    try { const r = await get('/api/todo?date=' + encodeURIComponent(d.date)); if (!el.isConnected) return;
      el.querySelector('[data-tdn]').textContent = r.count; el.querySelector('[data-tdn]').classList.toggle('z', !r.count);
      el.querySelector('[data-tds]').textContent = r.count ? `עדכונים שטרם נבדקו: ${r.cev.length} · חלקי: ${r.rows.partial.length} · בלי גובה: ${r.rows.noColl.length} · לא נאסף/לא ענו: ${r.rows.notGot.length + r.rows.noAns.length}` : 'הכל נבדק ✓';
    } catch { /* הכרטיס נשאר עם קישור בלבד */ }
  }, 0);
  return `<a class="card td-card" id="td-today" href="#/todo?date=${esc(d.date)}" style="display:block;text-decoration:none;color:inherit"><div class="row sp"><h2>לטיפול <span class="td-n z" data-tdn>…</span></h2><span class="btn sm">פתח</span></div><div class="small muted" data-tds>בודק…</div></a>`;
});
