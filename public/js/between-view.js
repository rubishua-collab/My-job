// ״החשבון בינינו״ — תצוגה אחת משותפת למנהל ולגובה (אותו קוד, אותם נתונים מהשרת). בלי תלות במסכי האפליקציה,
// כדי שגם דף הגבייה של הגובה (coll.html) וגם לשונית המנהל ישתמשו בה בדיוק כמו שהיא.
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const nf = (n) => { const v = Math.round((+n || 0) * 100) / 100; return (v < 0 ? '−' : '') + Math.abs(v).toLocaleString('he-IL', { maximumFractionDigits: 2 }); };
export const bwMoney = (n) => `<span class="bw-m${(+n || 0) < -0.004 ? ' neg' : ''}">${nf(n)} ₪</span>`;
const dmy = (d) => String(d || '').split('-').reverse().join('.');
const wday = (d) => { try { return new Date(d + 'T12:00:00').toLocaleDateString('he-IL', { weekday: 'long' }); } catch { return ''; } };
const hh = (t) => t ? new Date(t).toLocaleTimeString('he-IL', { timeZone: 'Asia/Jerusalem', hour: '2-digit', minute: '2-digit' }) : '';
export const addDays = (iso, n) => { const d = new Date(iso + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };

export function bwStyle() {
  if (document.getElementById('bw-style')) return;
  const s = document.createElement('style'); s.id = 'bw-style';
  s.textContent = `.bw{display:flex;flex-direction:column;gap:10px}
.bw-top{background:var(--band,#172B3A);color:var(--band-fg,#fff);border-radius:var(--r-lg,16px);padding:14px 16px}
.bw-top .l{font-size:14px;opacity:.85}.bw-top .v{font-size:30px;font-weight:800;line-height:1.2;font-variant-numeric:tabular-nums}
.bw-top .s{font-size:14px;margin-top:4px;opacity:.95}.bw-top .s b{font-variant-numeric:tabular-nums}
.bw-two{display:grid;grid-template-columns:1fr 1fr;gap:8px}
.bw-box{background:var(--surface,#fff);border:1px solid var(--line,#d6dde8);border-radius:var(--r,12px);padding:10px 12px}
.bw-box .l{font-size:13px;color:var(--muted,#5a6678)}.bw-box .v{font-size:20px;font-weight:700;font-variant-numeric:tabular-nums}
.bw-calc{width:100%;border-collapse:collapse;font-size:15px}.bw-calc td{padding:5px 2px;border-bottom:1px solid var(--line,#e3e6ea)}
.bw-calc td.a{text-align:left;white-space:nowrap;font-variant-numeric:tabular-nums}.bw-calc tr.t td{font-weight:800;border-bottom:0;border-top:2px solid var(--fg,#172B3A)}
.bw-calc tr.p td{color:var(--muted,#5a6678);font-size:13.5px}
.bw-per{display:flex;flex-wrap:wrap;gap:6px;align-items:end}.bw-per .in{max-width:150px;min-height:40px}
.bw-day{margin-top:4px}.bw-day h3{font-size:15px;margin:10px 0 4px;color:var(--muted,#5a6678)}
.bw-mv{display:grid;grid-template-columns:1fr auto;gap:2px 8px;padding:8px 10px;background:var(--surface,#fff);border:1px solid var(--line,#e3e6ea);border-radius:10px;margin-bottom:6px}
.bw-mv .n{font-weight:600}.bw-mv .bw-x{grid-column:1/-1;font-size:13px;color:var(--muted,#5a6678)}.bw-mv .acts{grid-column:1/-1;display:flex;gap:6px;flex-wrap:wrap;margin-top:4px}
.bw-mv.pend{border-style:dashed;background:var(--warn-bg,#FDF0D5)}.bw-jo{grid-column:1/-1;margin-top:6px;padding:6px 10px;border-radius:8px;background:#FFF3B0;border:1px solid #E8C36A;color:#6B4E00;font-size:13.5px;font-weight:600}.bw-jo a{color:inherit;text-decoration:underline}tr.jo td{color:#6B4E00;background:#FFF3B0}.bw-mv.off{opacity:.75}
.bw-m{font-variant-numeric:tabular-nums}.bw-m.neg{color:var(--neg,#B42318)}
.bw-f{display:grid;grid-template-columns:1fr 2fr auto;gap:6px;align-items:end}.bw-f .in{min-height:44px}
.bw-fixb{all:unset;cursor:pointer;font-size:13px;color:var(--accent,#0f6e66);text-decoration:underline;padding:6px 0;min-height:32px}
.bw-fix{grid-column:1/-1;display:grid;gap:6px;margin-top:6px;padding:10px;border:1px solid var(--line,#d6dde8);border-radius:10px;background:var(--surface2,#f4f6f8)}.bw-fix textarea{min-height:64px}
.bw-cl{border-radius:var(--r,12px);padding:10px 12px;border:1px solid var(--line,#d6dde8);background:var(--surface,#fff)}.bw-cl.ok{border-color:#9bd3b4;background:#eefaf2}.bw-cl.w{border-color:#e8c36a;background:var(--warn-bg,#FDF0D5)}
.bw-cr{display:grid;grid-template-columns:1fr auto;gap:2px 8px;padding:8px 0;border-top:1px solid var(--line,#e3e6ea)}.bw-cr .bw-crx{grid-column:1/-1;font-size:13px;color:var(--muted,#5a6678)}.bw-cr .acts{grid-column:1/-1;display:flex;gap:6px;flex-wrap:wrap}
.bw-st{font-size:12.5px;padding:2px 8px;border-radius:999px;background:var(--surface2,#eef1f5);white-space:nowrap;align-self:start}.bw-st.pending{background:#FDF0D5}.bw-st.done{background:#dff3e7}.bw-st.rejected{background:#fbe1df}
@media (max-width:520px){.bw-f{grid-template-columns:1fr 1fr}.bw-f button{grid-column:1/-1}}`;
  document.head.appendChild(s);
}

const r2b = (v) => Math.round((+v || 0) * 100) / 100;
const KIND = { got: ['נגבה', '+'], trin: ['העברה משליח', '+'], exp: ['הוצאה', '−'], xpend: ['הוצאה', '·'], xmgr: ['הוצאה', '·'], trout: ['העברה', '−'], hand: ['מסירה', '−'], hpend: ['מסירה', '·'], hrej: ['מסירה', '·'] };

// A = תשובת /between/account. opt: { manager, who } — manager מוסיף כפתורי אישור; הפעולות מחוברות ע״י bindBetween
export function betweenHTML(A, opt = {}) {
  const N = A.now, P = A.period, single = A.from === A.to;
  const byDate = new Map(); A.moves.forEach(m => { if (!byDate.has(m.date)) byDate.set(m.date, []); byDate.get(m.date).push(m); });
  const mv = (m) => {
    const [lbl, sg] = KIND[m.kind] || ['', ''], pend = m.kind === 'hpend' || m.kind === 'xpend', off = m.kind === 'xmgr' || m.kind === 'hrej';
    const acts = [];
    if (opt.manager && m.kind === 'hpend') acts.push(`<button class="btn sm" data-bw-ok="${esc(m.id)}">אשר שקיבלתי ${nf(m.a)} ₪</button><button class="btn sm ghost" data-bw-no="${esc(m.id)}">לא קיבלתי</button>`);
    if (opt.fix) acts.push(`<button type="button" class="bw-fixb" data-bw-fix="${A.moves.indexOf(m)}">משהו לא נכון? בקש תיקון</button>`);
    if (opt.manager && (m.kind === 'exp' || m.kind === 'xmgr') && m.key) acts.push(`<button class="btn sm ghost" data-bw-nf="${esc(m.key)}" data-date="${esc(m.date)}" data-v="${m.kind === 'exp' ? 1 : 0}">${m.kind === 'exp' ? 'שילמתי אני — לא לנכות מהגובה' : 'שולם מכספי הגבייה — לנכות'}</button>`);
    return `<div class="bw-mv${pend ? ' pend' : ''}${off ? ' off' : ''}" data-kind="${m.kind}"><div class="n">${esc(lbl)}${m.n && m.kind !== 'hand' && m.kind !== 'hpend' && m.kind !== 'hrej' ? ' · ' + esc(m.n) : m.kind === 'hand' ? ' · התקבלה' : m.kind === 'hpend' ? ' · ממתינה לאישור' : m.kind === 'hrej' ? ' · לא אושרה' : ''}${m.t ? ` <span class="small muted">${esc(m.t)}</span>` : m.at ? ` <span class="small muted">${hh(m.at)}</span>` : ''}</div>
      <div class="a">${sg === '·' ? `<span class="muted">${bwMoney(m.a)}</span>` : `${sg}${bwMoney(m.a)}`}</div>
      ${m.note || m.by ? `<div class="bw-x">${esc(m.note || '')}${m.by && (m.kind === 'hand' || m.kind === 'hpend' || m.kind === 'hrej') ? `${m.note ? ' · ' : ''}דיווח: ${esc(m.by)}${m.decBy ? ' · ' + (m.kind === 'hrej' ? 'דחה' : 'אישר') + ': ' + esc(m.decBy) + ' ' + hh(m.decAt) : ''}` : ''}</div>` : ''}
      ${opt.manager && m.jo ? `<div class="bw-jo" role="note">⚠ רשומה רק בחשבון גובים — לא ברשימת האיסוף של היום. אם הכסף באמת יצא — אין צורך לעשות כלום. אם לא — תקן או מחק אותה בחשבון הגובים.${(m.refs || []).find(r => r.k === 'c') ? ` <a href="#/acc/${encodeURIComponent((m.refs || []).find(r => r.k === 'c').id)}">פתח את חשבון הגובים</a>` : ''}</div>` : ''}
      ${acts.length ? `<div class="acts">${acts.join('')}</div>` : ''}</div>`;
  };
  const row = (l, v, cls = '') => `<tr class="${cls}"><td>${l}</td><td class="a">${v}</td></tr>`;
  const closes = A.closes || [], CR = A.corrections || [];
  const todayClosed = closes.some(x => x.date === A.today && x.status === 'closed');
  const clHTML = closes.map(x => x.status === 'closed'
    ? `<div class="bw-cl ${x.changes.length ? 'w' : 'ok'}" data-bw-closed="${esc(x.date)}"><b>היום ${dmy(x.date)} נסגר</b> · ${esc(x.by || '')} ${hh(x.at)} · יתרה בסוף היום בסגירה: <b>${nf(x.snap?.after)} ₪</b>
        ${x.changes.length ? `<div class="small" style="margin-top:4px"><b>שונה אחרי הסגירה:</b> ${x.changes.map(c => `${esc(c.l)} ${nf(c.was)} ← ${nf(c.now)} ₪`).join(' · ')}</div>` : ''}
        ${opt.owner ? `<div style="margin-top:6px"><button type="button" class="btn sm ghost" data-bw-reopen="${esc(x.date)}">פתיחה מחדש</button></div>` : ''}</div>`
    : `<div class="bw-cl" data-bw-reopened="${esc(x.date)}">היום ${dmy(x.date)} נפתח מחדש · ${esc(x.reopenBy || '')} ${hh(x.reopenAt)}${x.reopenNote ? ' · ' + esc(x.reopenNote) : ''}</div>`).join('');
  const canClose = opt.manager && single && A.to <= A.today && !closes.some(x => x.date === A.to && x.status === 'closed');
  const ST = { pending: 'ממתינה', done: 'טופלה', rejected: 'נדחתה' };
  const crHTML = CR.length || opt.fix ? `<div class="bw-box" id="bw-corr"><b>בקשות תיקון${CR.filter(x => x.status === 'pending').length ? ` (${CR.filter(x => x.status === 'pending').length} פתוחות)` : ''}</b>
      ${CR.map(x => `<div class="bw-cr" data-bw-cr="${esc(x.id)}"><div>${dmy(x.date)}${x.refText ? ' · ' + esc(x.refText) : ''}${x.refA != null ? ' · ' + nf(x.refA) + ' ₪' : ''}${x.want != null ? ` · <b>הסכום הנכון לפי הגובה: ${nf(x.want)} ₪</b>` : ''}</div><span class="bw-st ${esc(x.status)}">${ST[x.status] || esc(x.status)}</span>
        <div class="bw-crx">״${esc(x.note)}״ · ${esc(x.by || '')} ${hh(x.at)}${x.decBy ? ` · ${x.status === 'done' ? 'טופלה' : 'נדחתה'} על ידי ${esc(x.decBy)} ${hh(x.decAt)}` : ''}${x.decNote ? ` · ${esc(x.decNote)}` : ''}</div>
        ${opt.manager && x.status === 'pending' ? `<div class="acts"><button type="button" class="btn sm" data-bw-cdone="${esc(x.id)}">תיקנתי — טופל</button><button type="button" class="btn sm ghost" data-bw-cno="${esc(x.id)}">לא לתקן (עם הסבר)</button></div>` : ''}</div>`).join('')}
      ${!CR.length ? '<div class="small muted">אין בקשות תיקון.</div>' : ''}
      ${opt.fix ? `<div style="margin-top:6px"><button type="button" class="btn sm ghost" data-bw-fix="-1">בקשת תיקון על משהו אחר</button></div>` : ''}</div>` : '';
  return `<div class="bw" data-bw-c="${esc(A.c)}">
    <div class="bw-top" id="bw-top"><div class="l">${esc(A.c)} · כסף שנותר למסור ${opt.manager ? 'לי' : 'למנהל'} עכשיו</div><div class="v" id="bw-now">${bwMoney(N.toHand)}</div>
      ${N.pendingHand > 0.004 ? `<div class="s">מתוכם <b>${nf(N.pendingHand)} ₪</b> דווחו כמסירה וממתינים לאישור${opt.manager ? '' : ' המנהל'} · אחרי אישור: <b>${nf(N.afterPending)} ₪</b></div>` : ''}
      ${N.pendingExp > 0.004 ? `<div class="s">הוצאות של ${nf(N.pendingExp)} ₪ ממתינות לאישור ועוד לא נוכו</div>` : ''}</div>
    <div class="bw-two"><div class="bw-box"><div class="l">נותר לאסוף מלקוחות (היום)</div><div class="v">${bwMoney(N.left)}</div></div>
      <div class="bw-box"><div class="l">${opt.manager ? 'הגובה צריך למסור לי' : 'נותר למסור למנהל'}</div><div class="v">${bwMoney(N.toHand)}</div></div></div>
    ${clHTML}
    ${canClose ? `<div class="bw-box"><button type="button" class="btn ghost" data-bw-close="${esc(A.to)}">סגירת היום ${dmy(A.to)} ל${esc(A.c)}</button><div class="small muted" style="margin-top:4px">שומר את המספרים של היום. אחרי הסגירה אי אפשר לרשום עוד מסירה ליום הזה, ושינוי בנתונים יסומן ״שונה אחרי הסגירה״.</div></div>` : ''}
    ${opt.form && !opt.manager && todayClosed ? `<div class="bw-box small">המשרד סגר את היום. לדיווח נוסף על היום — פנה למשרד.</div>` : ''}
    ${opt.form && !(todayClosed && !opt.manager) ? `<form class="bw-box" id="bw-form" novalidate><b>${opt.manager ? 'קיבלתי כסף מ' + esc(A.c) : 'דיווח מסירת כסף למנהל'}</b>
      <div class="bw-f"><label class="small">סכום בש״ח<input class="in num" id="bw-a" inputmode="decimal" autocomplete="off" placeholder="0"></label><label class="small">הערה (לא חובה)<input class="in" id="bw-n" maxlength="200" autocomplete="off" placeholder="${opt.manager ? 'למשל: במשרד' : 'למשל: מסרתי במשרד'}"></label><button class="btn" id="bw-go" type="submit">${opt.manager ? 'רשום שקיבלתי' : 'דווח מסירה'}</button></div>
      <div class="small muted">${opt.manager ? 'נרשם כמסירה שהתקבלה ומפחית מיד את היתרה.' : 'אפשר גם חלק מהסכום. היתרה תקטן רק אחרי שהמנהל יאשר שקיבל.'}</div><div id="bw-ferr" role="alert"></div></form>` : ''}
    <div class="bw-box"><div class="bw-per"><label class="small">מתאריך<input class="in" type="date" id="bw-from" value="${esc(A.from)}" min="${esc(A.start)}" max="${esc(A.today)}"></label><label class="small">עד<input class="in" type="date" id="bw-to" value="${esc(A.to)}" min="${esc(A.start)}" max="${esc(A.today)}"></label>
      <button class="btn sm ghost" type="button" data-bw-r="0">היום</button><button class="btn sm ghost" type="button" data-bw-r="1">אתמול</button><button class="btn sm ghost" type="button" data-bw-r="7">7 ימים</button><button class="btn sm ghost" type="button" data-bw-r="all">מההתחלה</button></div>
      <h3 style="margin:10px 0 4px">${single ? esc(wday(A.from)) + ' ' + dmy(A.from) : dmy(A.from) + ' – ' + dmy(A.to)}</h3>
      <table class="bw-calc"><tbody>
        ${row(A.from <= A.start ? `יתרת פתיחה${A.openSet ? '' : ' (לא הוגדרה — 0)'}` : 'יתרה מהימים הקודמים', bwMoney(A.from <= A.start ? A.open : P.before))}
        ${row('+ נגבה מלקוחות', bwMoney(P.got))}
        ${P.trin ? row('+ העברות משליחים', bwMoney(P.trin)) : ''}
        ${P.loan ? row('− הלוואות שנמסרו ללקוחות', bwMoney(P.loan)) + row('− הוצאות אחרות שאושרו', bwMoney(r2b(P.exp - P.loan))) : row('− הוצאות שאושרו', bwMoney(P.exp))}
        ${P.trout ? row('− העברות לאחרים', bwMoney(P.trout)) : ''}
        ${row('− מסירות שהמנהל קיבל', bwMoney(P.hand))}
        ${row(single && A.to === A.today ? '= נותר למסור' : '= יתרה בסוף התקופה', bwMoney(P.after), 't')}
        ${P.hpend ? row('מסירות שממתינות לאישור (לא נוכו)', bwMoney(P.hpend), 'p') : ''}
        ${P.xpend ? row('הוצאות שממתינות לאישור (לא נוכו)', bwMoney(P.xpend), 'p') : ''}
        ${opt.manager && P.jo ? row(`⚠ מתוך ההוצאות: ${P.joN === 1 ? 'הוצאה אחת רשומה' : P.joN + ' הוצאות רשומות'} רק בחשבון גובים — לבדיקה (${P.joN === 1 ? 'מסומנת' : 'מסומנות'} בצהוב למטה)`, bwMoney(P.jo), 'p jo') : ''}
        ${P.xmgr ? row('הוצאות ששילם המנהל (לא מנוכות מהגובה)', bwMoney(P.xmgr), 'p') : ''}
        ${P.loanMgr ? row('הלוואות שנמסרו מכספי המנהל (לא מנוכות)', bwMoney(P.loanMgr), 'p') : ''}
        ${row(`נותר לאסוף מלקוחות בתקופה (${P.n} שורות)`, bwMoney(P.left), 'p')}
      </tbody></table>
      <div class="small muted" style="margin-top:6px">החשבון מתחיל ב-${dmy(A.start)}. כל גבייה, הוצאה ומסירה נספרת פעם אחת. יתרה שלא נמסרה עוברת ליום הבא.</div></div>
    ${crHTML}
    <div class="bw-day">${[...byDate.entries()].reverse().map(([d, L]) => `<h3>${esc(wday(d))} ${dmy(d)}</h3>${L.map(mv).join('')}`).join('') || '<div class="empty">אין תנועות בתקופה הזו</div>'}</div>
  </div>`;
}

// חיבור הפעולות. h = { load(from,to), report(a,note,opId), decide(id,approve), expPaid(key,date,byManager) }
export function bindBetween(root, A, h) {
  const go = (f, t) => h.load(f, t);
  root.querySelectorAll('[data-bw-r]').forEach(b => b.onclick = () => {
    const v = b.dataset.bwR, T = A.today;
    if (v === '0') go(T, T); else if (v === '1') { const y = addDays(T, -1); go(y < A.start ? A.start : y, y < A.start ? A.start : y); } else if (v === '7') { const f = addDays(T, -6); go(f < A.start ? A.start : f, T); } else go(A.start, T);
  });
  const f = root.querySelector('#bw-from'), t = root.querySelector('#bw-to');
  if (f && t) { const ch = () => { if (f.value && t.value) go(f.value, t.value); }; f.onchange = ch; t.onchange = ch; }
  root.querySelectorAll('[data-bw-ok],[data-bw-no]').forEach(b => b.onclick = async () => { b.disabled = true; try { await h.decide(b.dataset.bwOk || b.dataset.bwNo, !!b.dataset.bwOk); } catch (e) { b.disabled = false; alert(e.message); } });
  root.querySelectorAll('[data-bw-nf]').forEach(b => b.onclick = async () => { b.disabled = true; try { await h.expPaid(b.dataset.bwNf, b.dataset.date, b.dataset.v === '1'); } catch (e) { b.disabled = false; alert(e.message); } });
  const newOp = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));
  const run = async (b, fn) => { b.disabled = true; try { await fn(); } catch (e) { b.disabled = false; alert(e.message); } };
  root.querySelectorAll('[data-bw-close]').forEach(b => b.onclick = () => run(b, () => h.close(b.dataset.bwClose)));
  root.querySelectorAll('[data-bw-reopen]').forEach(b => b.onclick = () => { const n = prompt('למה פותחים מחדש את היום? (יירשם ביומן השינויים)'); if (n && n.trim()) run(b, () => h.reopen(b.dataset.bwReopen, n.trim())); });
  root.querySelectorAll('[data-bw-cdone]').forEach(b => b.onclick = () => { const n = prompt('מה תוקן? (לא חובה — הגובה יראה)', ''); if (n !== null) run(b, () => h.cdecide(b.dataset.bwCdone, true, n.trim())); });
  root.querySelectorAll('[data-bw-cno]').forEach(b => b.onclick = () => { const n = prompt('למה לא מתקנים? (הגובה יראה את ההסבר)'); if (n && n.trim()) run(b, () => h.cdecide(b.dataset.bwCno, false, n.trim())); });
  // ״בקש תיקון״ (גובה): טופס קצר מתחת לשורה — מה לא נכון + הסכום הנכון (לא חובה). לא משנה שום סכום עד שהמנהל מטפל
  root.querySelectorAll('[data-bw-fix]').forEach(b => b.onclick = () => {
    const i = +b.dataset.bwFix, m = i >= 0 ? A.moves[i] : null, host = b.closest('.bw-mv') || b.closest('#bw-corr');
    const old = root.querySelector('.bw-fix'); if (old) { const same = old.parentNode === host; old.remove(); if (same) return; }
    const f = document.createElement('form'); f.className = 'bw-fix'; f.noValidate = true; let op = null, busy = false;
    f.innerHTML = `<b>בקשת תיקון${m ? ` · ${esc((KIND[m.kind] || [''])[0])}${m.n ? ' ' + esc(m.n) : ''} ${nf(m.a)} ₪` : ''}</b>
      <label class="small">מה לא נכון?<textarea class="in" name="n" maxlength="400" placeholder="${m ? 'למשל: הלקוח שילם 300 ולא 400' : 'למשל: חסרה גבייה של לקוח…'}"></textarea></label>
      <label class="small">הסכום הנכון (לא חובה)<input class="in num" name="w" inputmode="decimal" autocomplete="off" style="max-width:160px"></label>
      <div class="row" style="gap:6px"><button class="btn sm" type="submit">שלח למשרד</button><button class="btn sm ghost" type="button" data-x>ביטול</button></div><div role="alert"></div>`;
    host.appendChild(f); f.n.focus();
    f.querySelector('[data-x]').onclick = () => f.remove();
    f.n.oninput = f.w.oninput = () => { op = null; };
    f.onsubmit = async (ev) => {
      ev.preventDefault(); if (busy) return;
      if (f.n.value.trim().length < 3) { f.querySelector('[role=alert]').innerHTML = '<div class="note err">כתוב מה לא נכון</div>'; f.n.focus(); return; }
      op = op || newOp(); busy = true; const btn = f.querySelector('[type=submit]'); btn.disabled = true; btn.textContent = 'שולח…';
      const ref = m ? { kind: m.kind, id: m.id, key: m.key, n: m.n || (KIND[m.kind] || [''])[0], a: m.a, date: m.date } : { date: A.to };
      try { await h.correct(ref, f.w.value.trim(), f.n.value.trim(), op); }
      catch (e) { busy = false; btn.disabled = false; btn.textContent = 'נסה שוב (לא יישלח פעמיים)'; f.querySelector('[role=alert]').innerHTML = `<div class="note err">${esc(e.network ? 'לא ברור אם נשלח בגלל בעיית קליטה. לחץ שוב — לא יישלח פעמיים.' : e.message)}</div>`; }
    };
  });
  const form = root.querySelector('#bw-form');
  if (form) {
    let op = null, busy = false; // מזהה פעולה אחד לכל דיווח: לחיצה כפולה / ניסיון חוזר אחרי ניתוק לא רושמים פעמיים
    const a = form.querySelector('#bw-a'), n = form.querySelector('#bw-n'), btn = form.querySelector('#bw-go'), er = form.querySelector('#bw-ferr');
    const reset = () => { op = null; };
    a.oninput = reset; n.oninput = reset;
    form.onsubmit = async (ev) => {
      ev.preventDefault(); if (busy) return;
      const v = Math.round(+String(a.value).replace(/[,\s₪]/g, '') * 100) / 100;
      if (!(v > 0)) { er.innerHTML = '<div class="note err">כתוב סכום בש״ח</div>'; a.focus(); return; }
      op = op || (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));
      busy = true; btn.disabled = true; btn.textContent = 'שומר…'; er.innerHTML = '';
      try { await h.report(v, n.value.trim(), op); }
      catch (e) { busy = false; btn.disabled = false; btn.textContent = 'נסה שוב (לא יירשם פעמיים)'; er.innerHTML = `<div class="note err">${esc(e.network ? 'לא ברור אם נשמר בגלל בעיית קליטה. לחץ שוב — הדיווח לא יירשם פעמיים.' : e.message)}</div>`; }
    };
  }
}
