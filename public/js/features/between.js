// ״ניהול גבייה יומית״ (לשונית מנהל) ו״החשבון בינינו״ מול כל גובה. הנתונים: /api/between/* — מחושבים בשרת מאותן רשימות
// איסוף וחשבונות גובים שהתוכנה כבר משתמשת בהן (אין עותק נפרד). אותה תצוגה בדיוק מוצגת לגובה בדף הגבייה שלו (between-view.js).
import { get, save, uid } from '../api.js';
import { $, $$, esc, money, dmy, weekday, todayISO, when, toast } from '../ui.js';
import { route, more, todayPanel } from '../registry.js';
import { App, onLive } from '../app.js';
import { betweenHTML, bindBetween, bwStyle } from '../between-view.js';

const CSS = `.dc-sum{display:grid;grid-template-columns:repeat(3,1fr);gap:8px}.dc-sum .k{background:var(--surface);border:1px solid var(--line);border-radius:12px;padding:10px}
.dc-sum .k .l{font-size:13px;color:var(--muted)}.dc-sum .k .v{font-size:20px;font-weight:700;font-variant-numeric:tabular-nums}.dc-sum .k.hl{background:var(--band);color:var(--band-fg)}.dc-sum .k.hl .l{color:var(--band-muted)}
@media(max-width:700px){.dc-sum{grid-template-columns:repeat(2,1fr)}}
.dc-c{display:grid;grid-template-columns:1fr auto;gap:4px 10px;align-items:center}.dc-c h2{margin:0}.dc-c .bal{font-size:20px;font-weight:800;font-variant-numeric:tabular-nums}
.dc-c .m{grid-column:1/-1;display:flex;flex-wrap:wrap;gap:4px 14px;font-size:14px;color:var(--muted)}.dc-c .m b{color:var(--fg)}
.dc-c .acts{grid-column:1/-1;display:flex;gap:8px;flex-wrap:wrap;margin-top:6px}.dc-c .acts .btn{flex:1;min-width:140px}
.dc-p{display:grid;grid-template-columns:1fr auto;gap:2px 8px;padding:9px 0;border-top:1px solid var(--line)}.dc-p .dc-x{grid-column:1/-1;display:flex;gap:6px;flex-wrap:wrap}`;
let styled = false; const style = () => { bwStyle(); if (styled) return; styled = true; const s = document.createElement('style'); s.textContent = CSS; document.head.appendChild(s); };

async function renderDaily(view, args, q) {
  style();
  let date = (q && q.get('date')) || todayISO();
  let off = null, timer = null;
  const draw = async () => {
    let D; try { D = await get('/api/between/summary?date=' + encodeURIComponent(date)); } catch (e) { view.innerHTML = `<div class="empty">${esc(e.message)}</div>`; return; }
    const y = window.scrollY, T = D.T, P = D.pending, PD = P.devices || [], nP = P.handovers.length + P.expenses.length + P.requests.length + PD.length;
    view.innerHTML = `<div class="band"><div class="grow"><div class="eyebrow">ניהול</div><h1>ניהול גבייה יומית</h1><div class="small" style="color:var(--band-muted)">${esc(weekday(date))} ${dmy(date)}</div></div>
      <label class="small" style="color:var(--band-fg)">תאריך<input class="in" type="date" id="dc-d" value="${esc(date)}" max="${esc(D.today)}" style="max-width:170px"></label></div>
    <div class="dc-sum">
      <div class="k"><div class="l">מתוכנן לגבייה</div><div class="v">${money(T.due)}</div></div>
      <div class="k"><div class="l">נאסף בפועל</div><div class="v">${money(T.got)}</div></div>
      <div class="k"><div class="l">נותר לאסוף מלקוחות</div><div class="v">${money(T.left)}</div></div>
      <div class="k"><div class="l">הוצאות מאושרות</div><div class="v">${money(T.exp)}</div>${T.xpend ? `<div class="small">+ ${money(T.xpend)} ממתינות</div>` : ''}</div>
      <div class="k"><div class="l">כסף שקיבלתי מהגובים</div><div class="v">${money(T.hand)}</div>${T.hpend ? `<div class="small">+ ${money(T.hpend)} ממתינות לאישור</div>` : ''}</div>
      <div class="k hl"><div class="l">יתרה למסירה (סוף היום)</div><div class="v">${money(T.bal)}</div></div></div>
    <div class="card" id="dc-pend"><div class="row sp"><h2>ממתין לפעולה שלי (${nP})</h2><a class="btn ghost sm" href="#/todo">לטיפול</a></div>
      ${!nP ? '<div class="small muted">אין כרגע דיווחים שממתינים לך.</div>' : ''}
      ${P.handovers.map(h => `<div class="dc-p" data-h="${esc(h.id)}"><div><b>${esc(h.c)}</b> דיווח מסירת כסף · ${dmy(h.date)} ${when(h.at).split(' ').pop()}${h.note ? ' · ' + esc(h.note) : ''}</div><div>${money(h.a)}</div>
        <div class="dc-x"><button class="btn sm" data-dc-ok="${esc(h.id)}">אשר שקיבלתי</button><button class="btn sm ghost" data-dc-no="${esc(h.id)}">לא קיבלתי</button><a class="btn sm ghost" href="#/between/${encodeURIComponent(h.c)}">החשבון בינינו</a></div></div>`).join('')}
      ${P.expenses.map(x => `<div class="dc-p" data-x="${x.id}"><div><b>${esc(x.c)}</b> · ${esc(x.text)} · ${dmy(x.date)}</div><div>${money(x.a)}</div>
        <div class="dc-x"><button class="btn sm" data-dc-seen="${x.id}">בדקתי — לאשר הוצאה</button>${x.work ? `<a class="btn sm ghost" href="#/acc/${esc(x.work)}?c=${encodeURIComponent(x.c)}">לתיקון / מחיקה</a>` : ''}</div></div>`).join('')}
      ${P.requests.length ? `<div class="dc-p"><div>${P.requests.length} בקשות שינוי סכום / מחיקה / תיקון הוצאה מגובים</div><div></div><div class="dc-x"><a class="btn sm ghost" href="#/todo">לטיפול</a></div></div>` : ''}
      ${PD.map(d => `<div class="dc-p" data-dv="${esc(d.id)}"><div><b>${esc(d.c)}</b> · מכשיר חדש ממתין לאישור: ${esc(d.label || '')} · משתמש ${esc(d.username || '')} · ${when(d.created)}</div><div></div>
        <div class="dc-x"><button class="btn sm" data-dc-dv="${esc(d.id)}">אשר מכשיר</button><button class="btn sm ghost" data-dc-dvno="${esc(d.id)}">חסום</button><a class="btn sm ghost" href="#/devices">מכשירים וכניסות</a></div></div>`).join('')}</div>
    ${D.rows.map(r => `<div class="card dc-c" data-dc-c="${esc(r.c)}"><h2>${esc(r.c)}</h2><div class="bal" title="נותר למסור עכשיו">${money(r.toHand)}</div>
      <div class="m"><span>מתוכנן <b>${money(r.due)}</b> · ${r.n} לקוחות</span><span>נאסף <b>${money(r.got)}</b></span><span>נותר לאסוף <b>${money(r.left)}</b></span><span>הוצאות <b>${money(r.exp)}</b>${r.xpend ? ` (+${money(r.xpend)} ממתינות)` : ''}</span><span>קיבלתי <b>${money(r.hand)}</b>${r.hpend ? ` (+${money(r.hpend)} ממתינות)` : ''}</span><span>יתרה בסוף ${dmy(date)} <b>${money(r.bal)}</b></span></div>
      <div class="acts">${D.work ? `<a class="btn ghost" href="#/acc/${esc(D.work)}?c=${encodeURIComponent(r.c)}">פתח דף גבייה</a>` : '<button class="btn ghost" disabled>אין דף גבייה לתאריך</button>'}<a class="btn" href="#/between/${encodeURIComponent(r.c)}?from=${esc(date)}&to=${esc(date)}">החשבון בינינו</a></div></div>`).join('') || '<div class="empty">אין גובים עם פעילות בתאריך הזה</div>'}
    <div class="card"><details><summary>הגדרות החשבון: תאריך התחלה ויתרות פתיחה</summary>
      <p class="small muted">החשבון מתחיל ב-<b>${dmy(D.start)}</b>. גביות, הוצאות ומסירות מלפני התאריך הזה לא נספרות. יתרת פתיחה = כסף שהיה אצל הגובה ביום ההתחלה ועוד לא נמסר.</p>
      <div class="row"><label class="field">תאריך התחלה<input class="in" type="date" id="dc-start" value="${esc(D.start)}" max="${esc(D.today)}"></label><button class="btn sm ghost" id="dc-start-s">שמור תאריך</button></div>
      ${D.rows.map(r => `<div class="row" style="margin-top:6px"><span style="min-width:110px;font-weight:600">${esc(r.c)}</span><input class="in num" data-open="${esc(r.c)}" inputmode="decimal" value="${r.openSet ? esc(r.open) : ''}" placeholder="0" style="max-width:140px"><button class="btn sm ghost" data-open-s="${esc(r.c)}">שמור יתרת פתיחה</button></div>`).join('')}
    </details></div>`;
    window.scrollTo(0, y);
    $('#dc-d', view).onchange = (e) => { date = e.target.value || todayISO(); history.replaceState(null, '', '#/daily-coll?date=' + date); draw(); };
    const act = async (b, url, body, msg) => { b.disabled = true; try { await save('POST', url, { opId: uid(), ...body }, { queue: false }); toast(msg); draw(); } catch (e) { b.disabled = false; toast(e.message); } };
    $$('[data-dc-ok]', view).forEach(b => b.onclick = () => act(b, `/api/between/handover/${encodeURIComponent(b.dataset.dcOk)}/decide`, { approve: true }, 'אושר — היתרה עודכנה'));
    $$('[data-dc-no]', view).forEach(b => b.onclick = () => { const note = prompt('סיבה (לא חובה) — הגובה יראה אותה'); if (note === null) return; act(b, `/api/between/handover/${encodeURIComponent(b.dataset.dcNo)}/decide`, { approve: false, note }, 'הדיווח סומן ״לא התקבל״'); });
    $$('[data-dc-dv]', view).forEach(b => b.onclick = () => act(b, `/api/devices/${encodeURIComponent(b.dataset.dcDv)}/decide`, { approve: true }, 'המכשיר אושר — הגובה נכנס'));
    $$('[data-dc-dvno]', view).forEach(b => b.onclick = () => { if (confirm('לחסום את המכשיר? הגובה לא יוכל להיכנס ממנו')) act(b, `/api/devices/${encodeURIComponent(b.dataset.dcDvno)}/decide`, { approve: false }, 'המכשיר נחסם'); });
    $$('[data-dc-seen]', view).forEach(b => b.onclick = () => act(b, `/api/cev/${b.dataset.dcSeen}/seen`, {}, 'ההוצאה אושרה'));
    $('#dc-start-s', view).onclick = (e) => act(e.target, '/api/between/config', { start: $('#dc-start', view).value }, 'תאריך ההתחלה נשמר');
    $$('[data-open-s]', view).forEach(b => b.onclick = () => act(b, '/api/between/config', { c: b.dataset.openS, open: view.querySelector(`[data-open="${CSS.escape(b.dataset.openS)}"]`).value }, 'יתרת הפתיחה נשמרה'));
  };
  await draw();
  // עדכון חי: דיווח של גובה (מסירה / גבייה / הוצאה) מופיע בלי רענון
  off = onLive && onLive(() => { clearTimeout(timer); timer = setTimeout(draw, 400); });
  return () => { clearTimeout(timer); if (typeof off === 'function') off(); };
}

async function renderBetween(view, args, q) {
  style();
  const c = args[0] || '';
  let from = q && q.get('from'), to = q && q.get('to');
  let off = null, timer = null;
  const draw = async () => {
    let A; try { A = await get(`/api/between/account?c=${encodeURIComponent(c)}${from ? '&from=' + from : ''}${to ? '&to=' + to : ''}`); } catch (e) { view.innerHTML = `<div class="empty">${esc(e.message)}</div>`; return; }
    const y = window.scrollY;
    view.innerHTML = `<div class="band"><div class="grow"><div class="eyebrow"><a href="#/daily-coll" style="color:inherit">ניהול גבייה יומית</a></div><h1>החשבון בינינו · ${esc(A.c)}</h1></div></div>${betweenHTML(A, { manager: true, form: true })}`;
    window.scrollTo(0, y);
    bindBetween(view, A, {
      load: (f, t) => { from = f; to = t; history.replaceState(null, '', `#/between/${encodeURIComponent(c)}?from=${f}&to=${t}`); draw(); },
      report: async (a, note, opId) => { await save('POST', '/api/between/handover', { c: A.c, a, note, opId }, { queue: false, label: 'קבלת כסף' }); toast('נרשם שקיבלת ' + a.toLocaleString('he-IL') + ' ₪'); draw(); },
      decide: async (id, approve) => { const note = approve ? '' : prompt('סיבה (לא חובה) — הגובה יראה אותה'); if (note === null) return draw(); await save('POST', `/api/between/handover/${encodeURIComponent(id)}/decide`, { approve, note, opId: uid() }, { queue: false }); toast(approve ? 'אושר — היתרה עודכנה' : 'סומן ״לא התקבל״'); draw(); },
      expPaid: async (key, date, byManager) => { await save('POST', '/api/between/expense-paid', { key, date, byManager, opId: uid() }, { queue: false }); toast(byManager ? 'ההוצאה סומנה ״שילמתי אני״ — לא מנוכה מהגובה' : 'ההוצאה מנוכה מכספי הגבייה'); draw(); },
    });
  };
  await draw();
  off = onLive && onLive(() => { clearTimeout(timer); timer = setTimeout(draw, 400); });
  return () => { clearTimeout(timer); if (typeof off === 'function') off(); };
}

// גובה מחובר לתוכנה (לא דרך קישור): רק החשבון שלו
async function renderMine(view) {
  style();
  let from = '', to = '';
  const draw = async () => {
    const A = await get(`/api/between/account${from ? `?from=${from}&to=${to}` : ''}`);
    view.innerHTML = `<div class="band"><div class="grow"><h1>החשבון בינינו</h1></div></div>${betweenHTML(A, { form: true })}`;
    bindBetween(view, A, {
      load: (f, t) => { from = f; to = t; draw(); },
      report: async (a, note, opId) => { await save('POST', '/api/between/handover', { a, note, opId }, { queue: false, label: 'דיווח מסירה' }); toast('הדיווח נשלח למנהל'); draw(); },
    });
  };
  await draw();
}

route('daily-coll', renderDaily);
route('between', (view, args, q) => (App.can.finance ? renderBetween : renderMine)(view, args, q));
more({ href: '#/daily-coll', label: 'ניהול גבייה יומית — גובים, כסף ו״החשבון בינינו״', can: A => A.can.finance, order: 0 });
more({ href: '#/between/me', label: 'החשבון בינינו', can: A => !A.can.finance && A.me?.role === 'collector', order: 0 });
todayPanel((d, A) => A.can.finance ? `<a class="btn" id="dc-today" href="#/daily-coll?date=${esc(d.date)}">ניהול גבייה יומית</a> ` : '');
