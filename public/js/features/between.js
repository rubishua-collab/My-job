// ״ניהול גבייה יומית״ (לשונית מנהל) ו״החשבון בינינו״ מול כל גובה. הנתונים: /api/between/* — מחושבים בשרת מאותן רשימות
// איסוף וחשבונות גובים שהתוכנה כבר משתמשת בהן (אין עותק נפרד). אותה תצוגה בדיוק מוצגת לגובה בדף הגבייה שלו (between-view.js).
import { get, save, uid } from '../api.js';
import { $, $$, esc, money, dmy, weekday, todayISO, when, toast } from '../ui.js';
import { route, more, todayPanel } from '../registry.js';
import { App, onLive } from '../app.js';
import { betweenHTML, bindBetween, bwStyle } from '../between-view.js';
import { specialSectionHTML, bindSpecialSection } from './specials.js';

const CSS = `.dc-sum{display:grid;grid-template-columns:repeat(3,1fr);gap:8px}.dc-sum .k{background:var(--surface);border:1px solid var(--line);border-radius:12px;padding:10px}
.dc-sum .k .l{font-size:13px;color:var(--muted)}.dc-sum .k .v{font-size:20px;font-weight:700;font-variant-numeric:tabular-nums}.dc-sum .k.hl{background:var(--band);color:var(--band-fg)}.dc-sum .k.hl .l{color:var(--band-muted)}
@media(max-width:700px){.dc-sum{grid-template-columns:repeat(2,1fr)}}
.dc-c{display:grid;grid-template-columns:1fr auto;gap:4px 10px;align-items:center}.dc-c h2{margin:0}.dc-c .bal{font-size:20px;font-weight:800;font-variant-numeric:tabular-nums}
.dc-c .m{grid-column:1/-1;display:flex;flex-wrap:wrap;gap:4px 14px;font-size:14px;color:var(--muted)}.dc-c .m b{color:var(--fg)}
.dc-c .acts{grid-column:1/-1;display:flex;gap:8px;flex-wrap:wrap;margin-top:6px}.dc-c .acts .btn{flex:1;min-width:140px}
.dc-cl{grid-column:1/-1;font-size:14px;padding:6px 10px;border-radius:8px;background:#eefaf2;border:1px solid #9bd3b4}.dc-cl.w{background:var(--warn-bg,#FDF0D5);border-color:#e8c36a}.dc-cl.b{background:var(--surface2,#f4f6f8);border-color:var(--line)}
.dc-p{display:grid;grid-template-columns:1fr auto;gap:2px 8px;padding:9px 0;border-top:1px solid var(--line)}.dc-p .dc-x{grid-column:1/-1;display:flex;gap:6px;flex-wrap:wrap}`;
let styled = false; const style = () => { bwStyle(); if (styled) return; styled = true; const s = document.createElement('style'); s.textContent = CSS; document.head.appendChild(s); };

async function renderDaily(view, args, q) {
  style();
  let date = (q && q.get('date')) || todayISO();
  let off = null, timer = null;
  const draw = async () => {
    let D, SP = null; try { [D, SP] = await Promise.all([get('/api/between/summary?date=' + encodeURIComponent(date)), get('/api/specials?date=' + encodeURIComponent(date)).catch(() => null)]); } catch (e) { view.innerHTML = `<div class="empty">${esc(e.message)}</div>`; return; }
    const y = window.scrollY, T = D.T, P = D.pending, PD = P.devices || [], PC = P.corrections || [], UB = P.unknownBy || 0, nP = P.handovers.length + P.expenses.length + P.requests.length + PD.length + PC.length + (UB ? 1 : 0);
    const openRows = D.rows.filter(r => !(r.close && r.close.status === 'closed')), readyRows = openRows.filter(r => !r.blockers.length);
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
      ${UB ? `<div class="dc-p" id="dc-ub"><div><b>${UB} גביות בלי ״מי אסף״</b> · נספרות כרגע אצל הגובה האחראי על הלקוח</div><div></div><div class="dc-x"><a class="btn sm" href="#/who-collected">לקבוע מי אסף</a></div></div>` : ''}
      ${PC.map(x => `<div class="dc-p" data-cr="${esc(x.id)}"><div><b>${esc(x.c)}</b> · בקשת תיקון · ${dmy(x.date)}${x.refText ? ' · ' + esc(x.refText) : ''}${x.want != null ? ' · הסכום הנכון לפי הגובה: ' + money(x.want) : ''}<div class="small muted">״${esc(x.note)}״</div></div><div>${x.refA != null ? money(x.refA) : ''}</div>
        <div class="dc-x"><a class="btn sm" href="#/between/${encodeURIComponent(x.c)}?from=${esc(x.date)}&to=${esc(x.date)}">פתח את החשבון לטיפול</a></div></div>`).join('')}
      ${PD.map(d => `<div class="dc-p" data-dv="${esc(d.id)}"><div><b>${esc(d.c)}</b> · מכשיר חדש ממתין לאישור: ${esc(d.label || '')} · משתמש ${esc(d.username || '')} · ${when(d.created)}</div><div></div>
        <div class="dc-x"><button class="btn sm" data-dc-dv="${esc(d.id)}">אשר מכשיר</button><button class="btn sm ghost" data-dc-dvno="${esc(d.id)}">חסום</button><a class="btn sm ghost" href="#/devices">מכשירים וכניסות</a></div></div>`).join('')}</div>
    ${D.rows.length ? `<div class="dc-hd" id="dc-hd-daily"><h2>איסוף יומי</h2><span><b>${D.rows.reduce((s, r) => s + (r.n || 0), 0)}</b> לקוחות · מתוכנן <b>${money(T.due)}</b></span></div>` : ''}
    ${D.rows.map(r => `<div class="card dc-c" data-dc-c="${esc(r.c)}"><h2>${esc(r.c)}</h2><div class="bal" title="נותר למסור עכשיו">${money(r.toHand)}</div>
      <div class="m"><span>מתוכנן <b>${money(r.due)}</b> · ${r.n} לקוחות</span><span>נאסף <b>${money(r.got)}</b></span><span>נותר לאסוף <b>${money(r.left)}</b></span><span>הוצאות <b>${money(r.exp)}</b>${r.xpend ? ` (+${money(r.xpend)} ממתינות)` : ''}</span><span>קיבלתי <b>${money(r.hand)}</b>${r.hpend ? ` (+${money(r.hpend)} ממתינות)` : ''}</span><span>יתרה בסוף ${dmy(date)} <b>${money(r.bal)}</b></span>${r.corr ? `<span style="color:var(--neg,#B42318)">${r.corr} בקשות תיקון פתוחות</span>` : ''}</div>
      ${r.close && r.close.status === 'closed' ? `<div class="dc-cl ${r.close.changes.length ? 'w' : ''}" data-dc-closed="${esc(r.c)}">✓ היום נסגר · ${esc(r.close.by || '')} ${when(r.close.at).split(' ').pop()}${r.close.changes.length ? ` · <b>שונה אחרי הסגירה:</b> ${r.close.changes.map(c => esc(c.l)).join(', ')}` : ''}</div>`
        : r.blockers.length ? `<div class="dc-cl b small">לפני סגירת היום: ${r.blockers.map(esc).join(' · ')}</div>` : ''}
      <div class="acts">${D.work ? `<a class="btn ghost" href="#/acc/${esc(D.work)}?c=${encodeURIComponent(r.c)}">פתח דף גבייה</a>` : '<button class="btn ghost" disabled>אין דף גבייה לתאריך</button>'}<a class="btn" href="#/between/${encodeURIComponent(r.c)}?from=${esc(date)}&to=${esc(date)}">החשבון בינינו</a>${!(r.close && r.close.status === 'closed') ? `<button class="btn ghost" data-dc-close="${esc(r.c)}" ${r.blockers.length ? 'disabled title="יש דברים שממתינים לאישור"' : ''}>סגירת היום</button>` : ''}</div></div>`).join('') || '<div class="empty">אין גובים עם פעילות בתאריך הזה</div>'}
    ${specialSectionHTML(SP, date)}
    ${D.rows.length ? `<div class="card" id="dc-closeall"><div class="row sp"><div><b>סגירת היום ${dmy(date)}</b><div class="small muted">${openRows.length ? `${D.rows.length - openRows.length} מתוך ${D.rows.length} גובים נסגרו.${openRows.length - readyRows.length ? ` ${openRows.length - readyRows.length} עוד לא מוכנים — יש דברים שממתינים לאישור.` : ''}` : 'כל הגובים נסגרו ✓'}</div></div>
      ${readyRows.length ? `<button class="btn" id="dc-close-all">סגור את היום ל-${readyRows.length} גובים</button>` : ''}</div></div>` : ''}
    <div class="card"><details><summary>הגדרות החשבון: תאריך התחלה ויתרות פתיחה</summary>
      <p class="small muted">החשבון מתחיל ב-<b>${dmy(D.start)}</b>. גביות, הוצאות ומסירות מלפני התאריך הזה לא נספרות. יתרת פתיחה = כסף שהיה אצל הגובה ביום ההתחלה ועוד לא נמסר.</p>
      <div class="row"><label class="field">תאריך התחלה<input class="in" type="date" id="dc-start" value="${esc(D.start)}" max="${esc(D.today)}"></label><button class="btn sm ghost" id="dc-start-s">שמור תאריך</button></div>
      ${D.rows.map(r => `<div class="row" style="margin-top:6px"><span style="min-width:110px;font-weight:600">${esc(r.c)}</span><input class="in num" data-open="${esc(r.c)}" inputmode="decimal" value="${r.openSet ? esc(r.open) : ''}" placeholder="0" style="max-width:140px"><button class="btn sm ghost" data-open-s="${esc(r.c)}">שמור יתרת פתיחה</button></div>`).join('')}
    </details></div>`;
    window.scrollTo(0, y);
    bindSpecialSection(view, SP, date, draw);
    $('#dc-d', view).onchange = (e) => { date = e.target.value || todayISO(); history.replaceState(null, '', '#/daily-coll?date=' + date); draw(); };
    const act = async (b, url, body, msg) => { b.disabled = true; try { await save('POST', url, { opId: uid(), ...body }, { queue: false }); toast(msg); draw(); } catch (e) { b.disabled = false; toast(e.message); } };
    $$('[data-dc-ok]', view).forEach(b => b.onclick = () => act(b, `/api/between/handover/${encodeURIComponent(b.dataset.dcOk)}/decide`, { approve: true }, 'אושר — היתרה עודכנה'));
    $$('[data-dc-no]', view).forEach(b => b.onclick = () => { const note = prompt('סיבה (לא חובה) — הגובה יראה אותה'); if (note === null) return; act(b, `/api/between/handover/${encodeURIComponent(b.dataset.dcNo)}/decide`, { approve: false, note }, 'הדיווח סומן ״לא התקבל״'); });
    $$('[data-dc-dv]', view).forEach(b => b.onclick = () => act(b, `/api/devices/${encodeURIComponent(b.dataset.dcDv)}/decide`, { approve: true }, 'המכשיר אושר — הגובה נכנס'));
    $$('[data-dc-dvno]', view).forEach(b => b.onclick = () => { if (confirm('לחסום את המכשיר? הגובה לא יוכל להיכנס ממנו')) act(b, `/api/devices/${encodeURIComponent(b.dataset.dcDvno)}/decide`, { approve: false }, 'המכשיר נחסם'); });
    $$('[data-dc-close]', view).forEach(b => b.onclick = () => { if (confirm(`לסגור את ${dmy(date)} ל${b.dataset.dcClose}? אחרי הסגירה אי אפשר לרשום עוד מסירה ליום הזה.`)) act(b, '/api/between/close', { c: b.dataset.dcClose, date }, 'היום נסגר ל' + b.dataset.dcClose); });
    const ca = $('#dc-close-all', view);
    if (ca) ca.onclick = async () => {
      if (!confirm(`לסגור את ${dmy(date)} ל-${readyRows.length} גובים?`)) return;
      ca.disabled = true;
      try { const r = await save('POST', '/api/between/close-all', { date, cs: readyRows.map(x => x.c), opId: uid() }, { queue: false }); toast(`נסגר ל-${r.closed.length} גובים` + (r.skipped.length ? ` · ${r.skipped.length} לא נסגרו` : '')); draw(); }
      catch (e) { ca.disabled = false; toast(e.message); }
    };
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
    view.innerHTML = `<div class="band"><div class="grow"><div class="eyebrow"><a href="#/daily-coll" style="color:inherit">ניהול גבייה יומית</a></div><h1>החשבון בינינו · ${esc(A.c)}</h1></div></div>${betweenHTML(A, { manager: true, form: true, owner: App.me?.role === 'owner' })}`;
    window.scrollTo(0, y);
    bindBetween(view, A, {
      load: (f, t) => { from = f; to = t; history.replaceState(null, '', `#/between/${encodeURIComponent(c)}?from=${f}&to=${t}`); draw(); },
      report: async (a, note, opId) => { await save('POST', '/api/between/handover', { c: A.c, a, note, opId }, { queue: false, label: 'קבלת כסף' }); toast('נרשם שקיבלת ' + a.toLocaleString('he-IL') + ' ₪'); draw(); },
      decide: async (id, approve) => { const note = approve ? '' : prompt('סיבה (לא חובה) — הגובה יראה אותה'); if (note === null) return draw(); await save('POST', `/api/between/handover/${encodeURIComponent(id)}/decide`, { approve, note, opId: uid() }, { queue: false }); toast(approve ? 'אושר — היתרה עודכנה' : 'סומן ״לא התקבל״'); draw(); },
      expPaid: async (key, date, byManager) => { await save('POST', '/api/between/expense-paid', { key, date, byManager, opId: uid() }, { queue: false }); toast(byManager ? 'ההוצאה סומנה ״שילמתי אני״ — לא מנוכה מהגובה' : 'ההוצאה מנוכה מכספי הגבייה'); draw(); },
      close: async (date) => { if (!confirm(`לסגור את ${dmy(date)} ל${A.c}? אחרי הסגירה אי אפשר לרשום עוד מסירה ליום הזה.`)) throw new Error('בוטל'); await save('POST', '/api/between/close', { c: A.c, date, opId: uid() }, { queue: false }); toast('היום נסגר'); draw(); },
      reopen: async (date, note) => { await save('POST', '/api/between/reopen', { c: A.c, date, note, opId: uid() }, { queue: false }); toast('היום נפתח מחדש'); draw(); },
      cdecide: async (id, done, note) => { await save('POST', `/api/between/correction/${encodeURIComponent(id)}/decide`, { done, note, opId: uid() }, { queue: false }); toast(done ? 'סומן ״טופל״' : 'הבקשה נדחתה'); draw(); },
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
    view.innerHTML = `<div class="band"><div class="grow"><h1>החשבון בינינו</h1></div></div>${betweenHTML(A, { form: true, fix: true })}`;
    bindBetween(view, A, {
      load: (f, t) => { from = f; to = t; draw(); },
      report: async (a, note, opId) => { await save('POST', '/api/between/handover', { a, note, opId }, { queue: false, label: 'דיווח מסירה' }); toast('הדיווח נשלח למנהל'); draw(); },
      correct: async (ref, want, note, opId) => { await save('POST', '/api/between/correction', { ref, want, note, opId }, { queue: false, label: 'בקשת תיקון' }); toast('הבקשה נשלחה למשרד'); draw(); },
    });
  };
  await draw();
}

// ״מי אסף״ שלא צוין: המנהל קובע מי אסף בפועל (הגובה עצמו / גובה אחר / שליח) — נשמר בשורה המקורית
async function renderWho(view) {
  style();
  let off = null, timer = null;
  const draw = async () => {
    let D; try { D = await get('/api/between/unknown-by'); } catch (e) { view.innerHTML = `<div class="empty">${esc(e.message)}</div>`; return; }
    const y = window.scrollY, byDate = new Map();
    D.items.forEach((x, i) => { x.i = i; if (!byDate.has(x.date)) byDate.set(x.date, []); byDate.get(x.date).push(x); });
    const opts = (x) => `<option value="">— בחר מי אסף —</option><option value="@">${esc(x.c || 'הגובה')} בעצמו</option>${D.names.filter(n => n !== x.c).map(n => `<option>${esc(n)}</option>`).join('')}<option value="~">שליח / אחר (לכתוב שם)…</option>`;
    view.innerHTML = `<div class="band"><div class="grow"><div class="eyebrow"><a href="#/daily-coll" style="color:inherit">ניהול גבייה יומית</a></div><h1>מי אסף?</h1><div class="small" style="color:var(--band-muted)">גביות שלא צוין בהן מי אסף בפועל</div></div></div>
    <div class="card"><p class="small muted" style="margin:0">עד שתבחר, הכסף נספר אצל הגובה האחראי על הלקוח. כשאתה בוחר — הכסף עובר לחשבון של מי שאסף (ב״החשבון בינינו״ וביומן הגובים). אם אסף שליח, הכסף נספר אצלו עד שמעביר לגובה. כל שינוי נרשם ביומן השינויים.</p></div>
    ${D.items.length ? [...byDate.entries()].map(([d, L]) => `<div class="card" data-ub-day="${esc(d)}"><div class="row sp"><h2>${esc(weekday(d))} ${dmy(d)} · ${L.length} גביות</h2><button class="btn sm ghost" data-ub-self="${esc(d)}">כולן — הגובה האחראי אסף בעצמו</button></div>
      ${L.map(x => `<div class="dc-p" data-ub="${x.i}"><div><b>${esc(x.n)}</b>${x.t ? ` <span class="small muted">${esc(x.t)}</span>` : ''} · גובה אחראי: ${esc(x.c || 'ללא גובה')}</div><div>${money(x.got)}</div>
        <div class="dc-x"><select class="in" data-ub-sel="${x.i}" style="max-width:260px">${opts(x)}</select><input class="in" data-ub-name="${x.i}" placeholder="שם השליח" maxlength="40" hidden style="max-width:180px"><button class="btn sm" data-ub-save="${x.i}" disabled>שמור</button></div></div>`).join('')}</div>`).join('')
      : '<div class="empty">✓ בכל הגביות מאז תחילת החשבון צוין מי אסף</div>'}`;
    window.scrollTo(0, y);
    const save1 = async (b, items, by, msg) => { b.disabled = true; try { const r = await save('POST', '/api/between/set-by', { items: items.map(x => ({ refs: x.refs })), by, opId: uid() }, { queue: false }); toast(msg + (r.changed ? '' : ' (כבר צוין בינתיים)')); draw(); } catch (e) { b.disabled = false; toast(e.message); } };
    $$('[data-ub-sel]', view).forEach(sel => sel.onchange = () => {
      const i = sel.dataset.ubSel, nm = view.querySelector(`[data-ub-name="${i}"]`), bt = view.querySelector(`[data-ub-save="${i}"]`);
      nm.hidden = sel.value !== '~'; if (!nm.hidden) nm.focus();
      bt.disabled = !sel.value || (sel.value === '~' && !nm.value.trim());
      nm.oninput = () => { bt.disabled = !nm.value.trim(); };
    });
    $$('[data-ub-save]', view).forEach(b => b.onclick = () => {
      const i = +b.dataset.ubSave, x = D.items[i], v = view.querySelector(`[data-ub-sel="${i}"]`).value, by = v === '~' ? view.querySelector(`[data-ub-name="${i}"]`).value.trim() : v;
      if (by) save1(b, [x], by, `נשמר: ${x.n} — ${by === '@' ? x.c + ' בעצמו' : by}`);
    });
    $$('[data-ub-self]', view).forEach(b => b.onclick = () => {
      const L = byDate.get(b.dataset.ubSelf); if (!confirm(`לסמן ש${L.length} הגביות של ${dmy(b.dataset.ubSelf)} נאספו על ידי הגובה האחראי בעצמו?`)) return;
      save1(b, L, '@', `נשמר ל-${L.length} גביות`);
    });
  };
  await draw();
  off = onLive && onLive((e) => { if (e && (e.col === 'accounts' || e.col === 'handovers') && !document.activeElement?.closest?.('[data-ub]')) { clearTimeout(timer); timer = setTimeout(draw, 500); } });
  return () => { clearTimeout(timer); if (typeof off === 'function') off(); };
}

route('who-collected', (view, args, q) => App.can.finance ? renderWho(view, args, q) : (view.innerHTML = '<div class="empty">אין לך הרשאה למסך הזה</div>'));
route('daily-coll', renderDaily);
route('between', (view, args, q) => (App.can.finance ? renderBetween : renderMine)(view, args, q));
more({ href: '#/daily-coll', label: 'ניהול גבייה יומית — גובים, כסף ו״החשבון בינינו״', can: A => A.can.finance, order: 0 });
more({ href: '#/who-collected', label: 'מי אסף? — גביות שלא צוין בהן מי אסף', can: A => A.can.finance, order: 0 });
more({ href: '#/between/me', label: 'החשבון בינינו', can: A => !A.can.finance && A.me?.role === 'collector', order: 0 });
todayPanel((d, A) => A.can.finance ? `<a class="btn" id="dc-today" href="#/daily-coll?date=${esc(d.date)}">ניהול גבייה יומית</a> ` : '');
