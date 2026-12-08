// ״גבייה מיוחדת״ בתחתית ״איסוף יום״ (אחרי ״בקשות הלוואה״): החובות מ״גביות מיוחדות בכרטיס״ של הפיצול לאותו תאריך.
// השרת (server/features/sp-work.js) מכניס לרשימת האיסוף שורה אחת לכל לקוח אצל כל גובה (sp:1), עם פירוט החובות (spd).
// כאן הן מוצגות בנפרד מהאיסוף הרגיל — לפי גובה, עם הסכום לגבייה, מה שנאסף והיתרה — ועם אותן פעולות גבייה (workRow מ-acc.js).
// תשלום חלקי יוצר שורת תשלום באותה קבוצה (spk) — היא נספרת בשורה של הלקוח ולא מוצגת כלקוח נוסף.
import { esc, money } from '../ui.js';
import { accountPanel } from '../registry.js';
import { workRow } from '../acc.js';
import { num, r2, sum, cleanColl, collKey, normName, normStatus, NOC_SP } from '../calc.js';

const CSS = `#wsp-panel .wsp-sum{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px;margin:6px 0 10px}
#wsp-panel .wsp-sum>div{background:var(--field);border:1px solid var(--line);border-radius:8px;padding:6px 8px}#wsp-panel .wsp-sum b{display:block;font-size:16px}
.wsp-coll{border-top:1px solid var(--line);padding-top:8px;margin-top:10px}.wsp-coll:first-of-type{border-top:0;margin-top:0}
.wsp-ch{display:flex;flex-wrap:wrap;justify-content:space-between;gap:4px 12px;align-items:baseline}.wsp-ch h3{margin:0}
.wsp-cust{border:1px solid var(--line);border-radius:10px;margin:8px 0;background:var(--surface)}
.wsp-cust>.wsp-hd{display:flex;flex-wrap:wrap;gap:4px 12px;justify-content:space-between;align-items:baseline;padding:8px 10px 0}
.wsp-hd .nm{font-weight:700;font-size:16px;overflow-wrap:anywhere}.wsp-amts{display:flex;flex-wrap:wrap;gap:4px 12px;font-size:14px}
.wsp-amts .left{font-weight:700}.wsp-cust .list{margin:0}.wsp-cust details{padding:0 10px 6px}.wsp-cust summary{cursor:pointer;font-size:13.5px}
.wsp-det td,.wsp-det th{font-size:13px}.wsp-pays{padding:0 10px 8px;font-size:13px}
@media (max-width:760px){#wsp-panel{margin-bottom:calc(150px + env(safe-area-inset-bottom,0px))}}`;
let cssDone = false;
const css = () => { if (cssDone) return; cssDone = true; const s = document.createElement('style'); s.textContent = CSS; document.head.appendChild(s); };

const gotOf = (e) => normStatus(e.s) === 'נאסף' ? (e.ga != null && e.ga !== '' ? num(e.ga) : num(e.a)) : 0;
// קבוצות לקוח: השורה שנוצרה מהרשימה + שורות התשלום / הפיצול שנוצרו ממנה
export function spGroupsOf(entries) {
  const G = new Map();
  for (const e of entries || []) {
    if (!e || !e.sp || (!e.n && !e.a)) continue;
    const id = e.spk || e._k; if (!G.has(id)) G.set(id, { id, main: null, parts: [] });
    const g = G.get(id); if (!e.spk || e._k === id) g.main = e; else g.parts.push(e);
  }
  return [...G.values()].map(g => {
    const all = (g.main ? [g.main] : []).concat(g.parts), m = g.main || g.parts[0];
    const due = r2(sum(all.map(o => o.pay ? gotOf(o) : num(o.a)))), got = r2(sum(all.map(gotOf)));
    const left = r2(sum(all.filter(o => !o.pay).map(o => Math.max(0, r2(num(o.a) - gotOf(o))))));
    return { ...g, m, all, due, got, left, c: cleanColl(m.c), n: m.n || '', p: m.p || '', spd: (g.main && g.main.spd) || m.spd || [] };
  });
}
const match = (g, f) => {
  if (!f) return true; const q = normName(f), d = f.replace(/\D/g, '');
  return normName(g.n).includes(q) || normName(g.c).includes(q) || g.spd.some(x => normName(x.n).includes(q)) || (d.length >= 3 && String(g.p).replace(/\D/g, '').includes(d));
};

function custHTML(ctx, g) {
  const rows = g.all.filter(o => !o.pay), pays = g.all.filter(o => o.pay);
  const det = g.spd.length ? `<details class="wsp-det"><summary>פירוט החובות (${g.spd.length})</summary><div class="tbl-wrap"><table><thead><tr><th>לקוח</th><th class="a">יתרה</th><th>הערה</th></tr></thead><tbody>${g.spd.map(x => `<tr><td>${esc(x.n)}${x.t ? ` · <span class="num">${esc(x.t)}</span>` : ''}</td><td class="a">${x.a == null ? 'לא צוין' : money(x.a)}</td><td>${esc(x.note || '')}</td></tr>`).join('')}</tbody></table></div></details>` : '';
  return `<div class="wsp-cust" data-wsp="${esc(g.id)}"><div class="wsp-hd"><span class="nm">${esc(g.n)}${g.spd.length > 1 ? ` <span class="pill acc">${g.spd.length} חובות</span>` : ''}</span>
    <span class="wsp-amts"><span>לגבייה <b class="num" data-wsp-due>${money(g.due)}</b></span><span>נאסף <b class="num" data-wsp-got>${money(g.got)}</b></span><span class="left">יתרה <b class="num" data-wsp-left>${money(g.left)}</b></span></span></div>
    ${g.p ? '' : '<div class="small muted" style="padding:0 10px">אין טלפון</div>'}${det}
    ${pays.length ? `<div class="wsp-pays">${pays.map(o => `<div>שולם <b>${money(gotOf(o))}</b>${o.c ? ` · ${esc(cleanColl(o.c))}` : ''}${o.mk && o.mk.u ? ` · סומן ע״י ${esc(o.mk.u)}` : ''}</div>`).join('')}</div>` : ''}
    <div class="list">${rows.map(o => workRow(ctx, o, cleanColl(o.c) || NOC_SP)).join('')}</div></div>`;
}
function panel(ctx) {
  css();
  const a = ctx.a, all = spGroupsOf(a.entries);
  const vis = all.filter(g => (!ctx.coll || collKey(g.c) === collKey(ctx.coll)) && match(g, ctx.filter || ''));
  const byC = new Map(); vis.forEach(g => { const k = collKey(g.c) || '~'; if (!byC.has(k)) byC.set(k, { c: g.c || NOC_SP, gs: [] }); byC.get(k).gs.push(g); });
  const C = [...byC.values()].sort((p, q) => (p.c === NOC_SP) - (q.c === NOC_SP) || p.c.localeCompare(q.c, 'he'));
  const T = { due: r2(sum(vis.map(g => g.due))), got: r2(sum(vis.map(g => g.got))), left: r2(sum(vis.map(g => g.left))) };
  return `<div class="card" id="wsp-panel"><div class="row sp"><h2>גבייה מיוחדת</h2><span class="small muted">${vis.length === 1 ? 'לקוח אחד' : vis.length + ' לקוחות'}</span></div>
    <p class="small muted" style="margin:0">החובות מ״גביות מיוחדות בכרטיס״ בפיצול של ${esc(a.date || '')}${ctx.coll ? ` · ${esc(ctx.coll)}` : ''}. רק מה שנאסף בפועל נכנס ל״נגבה״ ולחשבון הגובה; היתרה לא נכנסת ל״צפוי״.</p>
    ${vis.length ? `<div class="wsp-sum"><div><span class="small muted">לגבייה</span><b class="num" id="wsp-t-due">${money(T.due)}</b></div><div><span class="small muted">נאסף</span><b class="num" id="wsp-t-got">${money(T.got)}</b></div><div><span class="small muted">יתרה</span><b class="num" id="wsp-t-left">${money(T.left)}</b></div></div>
    ${C.map(B => `<div class="wsp-coll" data-wsp-c="${esc(B.c)}"><div class="wsp-ch"><h3>${esc(B.c)}</h3><span class="small">גבייה מיוחדת <b class="num">${money(r2(sum(B.gs.map(g => g.due))))}</b> · נאסף <b class="num">${money(r2(sum(B.gs.map(g => g.got))))}</b> · יתרה <b class="num">${money(r2(sum(B.gs.map(g => g.left))))}</b></span></div>
      ${B.gs.sort((p, q) => p.n.localeCompare(q.n, 'he')).map(g => custHTML(ctx, g)).join('')}</div>`).join('')}`
    : '<div class="empty small" id="wsp-empty">אין גבייה מיוחדת לתאריך ולסינון שנבחרו</div>'}</div>`;
}
accountPanel('work', panel);
