// ״בדיקת התאמה — סיכום סוף יום״: סריקה של כל רשימות האיסוף (כל הגובים, כל התאריכים). קריאה בלבד — לא משנה שום נתון.
// לכל גובה ותאריך שבהם הסכום שהוצג בתיבת סוף היום (גרסאות קודמות) שונה מהסכום הנכון לפי שורות הטבלה — ההפרש והרשומות שגרמו לו.
import { get } from '../api.js';
import { esc, money, dmy } from '../ui.js';
import { route, more } from '../registry.js';
import { App } from '../app.js';

route('settle-audit', async (view) => {
  if (!App.can.finance) { view.innerHTML = '<div class="empty">אין לך הרשאה למסך הזה</div>'; return; }
  view.innerHTML = '<div class="card"><h2>בדיקת התאמה — סיכום סוף יום</h2><p class="muted">סורק את כל החשבונות…</p></div>';
  let A; try { A = await get('/api/settle/audit'); } catch (e) { view.innerHTML = '<div class="note err">' + esc(e.message || 'שגיאה') + '</div>'; return; }
  const T = A.totals;
  const head = `<div class="card"><h2>בדיקת התאמה — סיכום סוף יום</h2>
    <p class="small muted">נסרקו ${A.dates} תאריכים. ״הוצג״ = מה שהציגה תיבת סוף היום בגרסה הקודמת; ״נכון״ = לפי שורות הגבייה וההוצאות בטבלה של אותו יום. הבדיקה לא משנה שום נתון.</p>
    <div class="kpis"><div class="kpi ${T.n ? 'bad' : 'good'}"><div class="l">גובה·תאריך עם הפרש</div><div class="v">${T.n}</div></div><div class="kpi"><div class="l">גובים</div><div class="v">${T.colls}</div></div><div class="kpi"><div class="l">סך ההפרשים (נטו)</div><div class="v">${money(T.sumDiff)}</div></div><div class="kpi"><div class="l">סך ההפרשים (מוחלט)</div><div class="v">${money(T.sumAbs)}</div></div></div>
    ${A.verify.length ? `<div class="note err">נמצאו ${A.verify.length} אי התאמות בתוך רשימות האיסוף עצמן (שורות או הוצאות כפולות):<br>${A.verify.map(e => esc(dmy(e.date) + ' · ' + e.c + ' · ' + e.what + (e.detail ? ' · ' + e.detail : ''))).join('<br>')}</div>` : '<div class="note ok">בתוך כל רשימות האיסוף: השורות, הסיכומים וההוצאות תואמים עד האגורה.</div>'}
    ${A.dups.length ? `<div class="note warn">תאריכים עם יותר מרשימת איסוף אחת: ${A.dups.map(d => esc(dmy(d.date))).join(', ')}</div>` : ''}</div>`;
  const rows = A.rows.map(x => `<div class="card sa-row" data-date="${esc(x.date)}" data-c="${esc(x.c)}"><div class="row sp"><h3 style="margin:0">${esc(x.c)} · ${esc(dmy(x.date))}</h3><a class="btn ghost sm" href="#/acc/${esc((x.works || [])[0] || '')}">פתח את היום</a></div>
    <table class="tbl"><thead><tr><th></th><th class="a">הוצג</th><th class="a">נכון</th></tr></thead><tbody>
    <tr><td>נאסף בפועל</td><td class="a">${money(x.shownGot)}</td><td class="a">${money(x.got)}</td></tr>
    <tr><td>הוצאות</td><td class="a">${money(x.shownExp)}</td><td class="a">${money(x.exp)}</td></tr>
    <tr><td><b>נשאר אצל הגובה סוף יום</b></td><td class="a"><b>${money(x.shownEnd)}</b></td><td class="a"><b>${money(x.end)}</b></td></tr>
    <tr><td><b>הפרש</b></td><td class="a" colspan="2"><b class="${x.diff ? 'neg' : ''}">${money(x.diff)}</b></td></tr></tbody></table>
    <div class="small" style="margin-top:6px"><b>מקור ההפרש:</b><ul style="margin:4px 0;padding-inline-start:20px">${x.causes.map(c => '<li>' + esc(c.text) + '</li>').join('') || '<li>לא אותר</li>'}</ul></div></div>`).join('');
  view.innerHTML = head + (rows || '<div class="card"><div class="note ok">לא נמצאו הפרשים בין מה שהוצג לבין השורות בטבלה.</div></div>');
});
more({ href: '#/settle-audit', label: 'בדיקת התאמה — סיכום סוף יום (כל החשבונות)', can: A => A.can.finance, order: 0 });
