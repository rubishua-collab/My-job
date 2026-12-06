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
.bw-mv.pend{border-style:dashed;background:var(--warn-bg,#FDF0D5)}.bw-mv.off{opacity:.75}
.bw-m{font-variant-numeric:tabular-nums}.bw-m.neg{color:var(--neg,#B42318)}
.bw-f{display:grid;grid-template-columns:1fr 2fr auto;gap:6px;align-items:end}.bw-f .in{min-height:44px}
@media (max-width:520px){.bw-f{grid-template-columns:1fr 1fr}.bw-f button{grid-column:1/-1}}`;
  document.head.appendChild(s);
}

const KIND = { got: ['נגבה', '+'], trin: ['העברה משליח', '+'], exp: ['הוצאה', '−'], xpend: ['הוצאה', '·'], xmgr: ['הוצאה', '·'], trout: ['העברה', '−'], hand: ['מסירה', '−'], hpend: ['מסירה', '·'], hrej: ['מסירה', '·'] };

// A = תשובת /between/account. opt: { manager, who } — manager מוסיף כפתורי אישור; הפעולות מחוברות ע״י bindBetween
export function betweenHTML(A, opt = {}) {
  const N = A.now, P = A.period, single = A.from === A.to;
  const byDate = new Map(); A.moves.forEach(m => { if (!byDate.has(m.date)) byDate.set(m.date, []); byDate.get(m.date).push(m); });
  const mv = (m) => {
    const [lbl, sg] = KIND[m.kind] || ['', ''], pend = m.kind === 'hpend' || m.kind === 'xpend', off = m.kind === 'xmgr' || m.kind === 'hrej';
    const acts = [];
    if (opt.manager && m.kind === 'hpend') acts.push(`<button class="btn sm" data-bw-ok="${esc(m.id)}">אשר שקיבלתי ${nf(m.a)} ₪</button><button class="btn sm ghost" data-bw-no="${esc(m.id)}">לא קיבלתי</button>`);
    if (opt.manager && (m.kind === 'exp' || m.kind === 'xmgr') && m.key) acts.push(`<button class="btn sm ghost" data-bw-nf="${esc(m.key)}" data-date="${esc(m.date)}" data-v="${m.kind === 'exp' ? 1 : 0}">${m.kind === 'exp' ? 'שילמתי אני — לא לנכות מהגובה' : 'שולם מכספי הגבייה — לנכות'}</button>`);
    return `<div class="bw-mv${pend ? ' pend' : ''}${off ? ' off' : ''}" data-kind="${m.kind}"><div class="n">${esc(lbl)}${m.n && m.kind !== 'hand' && m.kind !== 'hpend' && m.kind !== 'hrej' ? ' · ' + esc(m.n) : m.kind === 'hand' ? ' · התקבלה' : m.kind === 'hpend' ? ' · ממתינה לאישור' : m.kind === 'hrej' ? ' · לא אושרה' : ''}${m.t ? ` <span class="small muted">${esc(m.t)}</span>` : m.at ? ` <span class="small muted">${hh(m.at)}</span>` : ''}</div>
      <div class="a">${sg === '·' ? `<span class="muted">${bwMoney(m.a)}</span>` : `${sg}${bwMoney(m.a)}`}</div>
      ${m.note || m.by ? `<div class="bw-x">${esc(m.note || '')}${m.by && (m.kind === 'hand' || m.kind === 'hpend' || m.kind === 'hrej') ? `${m.note ? ' · ' : ''}דיווח: ${esc(m.by)}${m.decBy ? ' · ' + (m.kind === 'hrej' ? 'דחה' : 'אישר') + ': ' + esc(m.decBy) + ' ' + hh(m.decAt) : ''}` : ''}</div>` : ''}
      ${acts.length ? `<div class="acts">${acts.join('')}</div>` : ''}</div>`;
  };
  const row = (l, v, cls = '') => `<tr class="${cls}"><td>${l}</td><td class="a">${v}</td></tr>`;
  return `<div class="bw" data-bw-c="${esc(A.c)}">
    <div class="bw-top" id="bw-top"><div class="l">${esc(A.c)} · כסף שנותר למסור ${opt.manager ? 'לי' : 'למנהל'} עכשיו</div><div class="v" id="bw-now">${bwMoney(N.toHand)}</div>
      ${N.pendingHand > 0.004 ? `<div class="s">מתוכם <b>${nf(N.pendingHand)} ₪</b> דווחו כמסירה וממתינים לאישור${opt.manager ? '' : ' המנהל'} · אחרי אישור: <b>${nf(N.afterPending)} ₪</b></div>` : ''}
      ${N.pendingExp > 0.004 ? `<div class="s">הוצאות של ${nf(N.pendingExp)} ₪ ממתינות לאישור ועוד לא נוכו</div>` : ''}</div>
    <div class="bw-two"><div class="bw-box"><div class="l">נותר לאסוף מלקוחות (היום)</div><div class="v">${bwMoney(N.left)}</div></div>
      <div class="bw-box"><div class="l">${opt.manager ? 'הגובה צריך למסור לי' : 'נותר למסור למנהל'}</div><div class="v">${bwMoney(N.toHand)}</div></div></div>
    ${opt.form ? `<form class="bw-box" id="bw-form" novalidate><b>${opt.manager ? 'קיבלתי כסף מ' + esc(A.c) : 'דיווח מסירת כסף למנהל'}</b>
      <div class="bw-f"><label class="small">סכום בש״ח<input class="in num" id="bw-a" inputmode="decimal" autocomplete="off" placeholder="0"></label><label class="small">הערה (לא חובה)<input class="in" id="bw-n" maxlength="200" autocomplete="off" placeholder="${opt.manager ? 'למשל: במשרד' : 'למשל: מסרתי במשרד'}"></label><button class="btn" id="bw-go" type="submit">${opt.manager ? 'רשום שקיבלתי' : 'דווח מסירה'}</button></div>
      <div class="small muted">${opt.manager ? 'נרשם כמסירה שהתקבלה ומפחית מיד את היתרה.' : 'אפשר גם חלק מהסכום. היתרה תקטן רק אחרי שהמנהל יאשר שקיבל.'}</div><div id="bw-ferr" role="alert"></div></form>` : ''}
    <div class="bw-box"><div class="bw-per"><label class="small">מתאריך<input class="in" type="date" id="bw-from" value="${esc(A.from)}" min="${esc(A.start)}" max="${esc(A.today)}"></label><label class="small">עד<input class="in" type="date" id="bw-to" value="${esc(A.to)}" min="${esc(A.start)}" max="${esc(A.today)}"></label>
      <button class="btn sm ghost" type="button" data-bw-r="0">היום</button><button class="btn sm ghost" type="button" data-bw-r="1">אתמול</button><button class="btn sm ghost" type="button" data-bw-r="7">7 ימים</button><button class="btn sm ghost" type="button" data-bw-r="all">מההתחלה</button></div>
      <h3 style="margin:10px 0 4px">${single ? esc(wday(A.from)) + ' ' + dmy(A.from) : dmy(A.from) + ' – ' + dmy(A.to)}</h3>
      <table class="bw-calc"><tbody>
        ${row(A.from <= A.start ? `יתרת פתיחה${A.openSet ? '' : ' (לא הוגדרה — 0)'}` : 'יתרה מהימים הקודמים', bwMoney(A.from <= A.start ? A.open : P.before))}
        ${row('+ נגבה מלקוחות', bwMoney(P.got))}
        ${P.trin ? row('+ העברות משליחים', bwMoney(P.trin)) : ''}
        ${row('− הוצאות שאושרו', bwMoney(P.exp))}
        ${P.trout ? row('− העברות לאחרים', bwMoney(P.trout)) : ''}
        ${row('− מסירות שהמנהל קיבל', bwMoney(P.hand))}
        ${row(single && A.to === A.today ? '= נותר למסור' : '= יתרה בסוף התקופה', bwMoney(P.after), 't')}
        ${P.hpend ? row('מסירות שממתינות לאישור (לא נוכו)', bwMoney(P.hpend), 'p') : ''}
        ${P.xpend ? row('הוצאות שממתינות לאישור (לא נוכו)', bwMoney(P.xpend), 'p') : ''}
        ${P.xmgr ? row('הוצאות ששילם המנהל (לא מנוכות מהגובה)', bwMoney(P.xmgr), 'p') : ''}
        ${row(`נותר לאסוף מלקוחות בתקופה (${P.n} שורות)`, bwMoney(P.left), 'p')}
      </tbody></table>
      <div class="small muted" style="margin-top:6px">החשבון מתחיל ב-${dmy(A.start)}. כל גבייה, הוצאה ומסירה נספרת פעם אחת. יתרה שלא נמסרה עוברת ליום הבא.</div></div>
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
