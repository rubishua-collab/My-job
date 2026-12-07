// ״גביות מיוחדות בכרטיס״ — קובץ רשות שני לתאריך הפיצול: לקוחות שניתקו קשר ואינם משלמים. רשימת מעקב בלבד:
// נשמרת בנפרד (/api/specials, לפי תאריך), לא נכנסת לסכום המתוכנן / שנאסף / חשבון הגובה. מנהל בלבד.
// כאן: קריאת הקובץ ומיפוי עמודות (עמודה לא מזוהה — בוחרים לאיזה שדה היא שייכת), שני כרטיסי ההעלאה במסך עריכת הפיצול,
// והמקטע במסך ״ניהול גבייה יומית״ (מתחת לסיכום היום, לפני רשימת הגובים).
import { get, save, uid } from '../api.js';
import { $, $$, esc, money, fmt, dmy, when, toast, openSheet } from '../ui.js';
import { R } from '../registry.js';
import { num, r2, phShow } from '../calc.js';
import { readTables, cell, TOTAL_RE } from './imports-core.js';

const ACCEPT = '.xls,.xlsx,.xml,.csv,.htm,.html,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/xml,text/csv';
const CSS = `.sp-ups{display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-bottom:12px}@media(max-width:700px){.sp-ups{grid-template-columns:1fr}}
.sp-ups .card{margin:0;display:grid;gap:8px;align-content:start}.sp-ups h3{margin:0;font-size:17px}.sp-ups .sp-amber{border-inline-start:5px solid #d97706}
.sp-ups .sp-f{font-size:14px}.sp-ups .sp-f b{word-break:break-all}.sp-ups .btn{justify-self:start;min-height:44px}
.spx{border-inline-start:6px solid #d97706;padding:0}.spx>summary{list-style:none;cursor:pointer;display:flex;flex-wrap:wrap;align-items:center;gap:6px 14px;padding:12px 14px;background:#fff7e6;border-radius:12px}
.spx>summary::-webkit-details-marker{display:none}.spx>summary::before{content:'▸';color:#b45309;font-weight:800;transition:transform .15s}.spx[open]>summary::before{transform:rotate(90deg)}
.spx[open]>summary{border-radius:12px 12px 0 0}.spx .spx-t{font-size:18px;font-weight:800;color:#92400e}.spx .spx-n{font-size:15px;color:#78350f}.spx .spx-n b{font-variant-numeric:tabular-nums}
.spx .spx-b{padding:4px 14px 12px}.spx table{width:100%;border-collapse:collapse;text-align:right}.spx th,.spx td{padding:8px 6px;border-top:1px solid var(--line);vertical-align:top;text-align:right}
.spx th{font-size:13px;color:var(--muted);font-weight:600}.spx td.a{font-variant-numeric:tabular-nums;white-space:nowrap;font-weight:700}.spx td.a.u{color:var(--muted);font-weight:400}
.spx .ph{direction:ltr;unicode-bidi:isolate;white-space:nowrap}.spx .spx-ft{display:flex;flex-wrap:wrap;gap:8px 14px;align-items:center;margin-top:10px;font-size:13px;color:var(--muted)}
@media(max-width:700px){.spx thead{display:none}.spx table,.spx tbody,.spx tr,.spx td{display:block}.spx tr{border:1px solid var(--line);border-radius:12px;padding:8px 10px;margin-top:8px;background:var(--surface)}
.spx td{border:0;padding:3px 0}.spx td.nm{font-size:17px;font-weight:700}.spx td[data-l]::before{content:attr(data-l) ': ';color:var(--muted);font-weight:400}}
.spx-empty{display:flex;flex-wrap:wrap;align-items:center;gap:8px 12px;padding:10px 14px;border-inline-start:6px solid #f3c98b}.spx-empty .t{color:#92400e;font-weight:700}
.spm{display:grid;gap:6px;margin:8px 0}.spm .r{display:grid;grid-template-columns:1fr 1fr;gap:8px;align-items:center;padding:6px 8px;border:1px solid var(--line);border-radius:10px}
.mgnotes{display:grid;gap:6px;margin-top:8px;max-width:min(78vw,640px)}.mgn{display:grid;grid-template-columns:minmax(90px,auto) 1fr;gap:8px;align-items:center}.mgn span{font-variant-numeric:tabular-nums;white-space:nowrap;font-size:14px}
.clr-opts{display:grid;gap:8px;margin:10px 0}.clr-o{display:flex;gap:10px;align-items:flex-start;padding:10px 12px;border:1px solid var(--line);border-radius:12px;cursor:pointer}.clr-o:has(input:checked){border-color:#b91c1c;background:#fef2f2}
.clr-o input{margin-top:4px;width:20px;height:20px}.clr-o small{display:block;color:var(--muted);font-size:14px}.clr-snaps{display:grid;gap:8px}.clr-snap{margin:0;display:grid;gap:4px}.clr-snap .btn{justify-self:start}
.ed-sprec{border-inline-start:6px solid #d97706}.ed-sprec h2{color:#92400e}
.spx td .sub{display:block;font-size:13px;color:var(--muted);font-weight:400}.dc-hd{display:flex;flex-wrap:wrap;align-items:baseline;gap:4px 12px;margin:14px 2px 6px}.dc-hd h2{margin:0;font-size:19px}.dc-hd span{color:var(--muted)}
.spm .r.u{border-color:#e8a23a;background:#fff7e6}.spm .r .h{font-weight:600;word-break:break-word}.spm .r .h small{display:block;color:var(--muted);font-weight:400}`;
let styled = false; const style = () => { if (styled) return; styled = true; const s = document.createElement('style'); s.textContent = CSS; document.head.appendChild(s); };

// ---- קריאת הקובץ ----
export const FIELDS = [['n', 'שם הלקוח'], ['fn', 'שם פרטי'], ['ln', 'שם משפחה'], ['ph', 'טלפון'], ['bal', 'יתרת חוב'], ['note', 'הערה'], ['ign', 'לא לשמור (התעלם)']];
const guess = (h) => {
  const s = cell(h);
  if (!s) return null;
  if (/שם\s*פרטי/.test(s)) return 'fn';
  if (/שם\s*משפחה/.test(s)) return 'ln';
  if (/טלפון|נייד|פלאפון|סלולר|phone|mobile/i.test(s)) return 'ph';
  if (/יתר|חוב|סכום|balance|amount/i.test(s)) return 'bal';
  if (/הער|סיבה|סטטוס|פירוט|מצב|note|remark/i.test(s)) return 'note';
  if (/^שם|לקוח|חייב|name/i.test(s)) return 'n';
  return null;
};
// שורת הכותרות: השורה הראשונה (מתוך 30) שיש בה שם ועוד שדה מזוהה
export function parseSpecial(tables) {
  for (const t of tables || []) for (let r = 0; r < Math.min((t || []).length, 30); r++) {
    const row = Array.from(t[r] || [], cell); const g = row.map(guess);
    const hasName = g.includes('n') || g.includes('fn') || g.includes('ln');
    if (hasName && g.filter(Boolean).length >= 2) {
      let width = row.length; for (let i = r + 1; i < Math.min(t.length, r + 60); i++) width = Math.max(width, (t[i] || []).length);
      const cols = Array.from({ length: width }, (_, i) => ({ i, h: row[i] || '', f: g[i] || null, sample: (t.slice(r + 1, r + 6).map(x => cell((x || [])[i])).find(Boolean) || '') }));
      const used = new Set(); cols.forEach(c => { if (c.f && c.f !== 'note' && used.has(c.f)) c.f = null; if (c.f) used.add(c.f); }); // שדה אחד לכל עמודה (הערות — אפשר כמה)
      return { raw: t, hdr: r, cols };
    }
  }
  return null;
}
export function rowsOf(P) {
  const by = (f) => P.cols.filter(c => (c.pick || c.f) === f).map(c => c.i);
  const [N, FN, LN, PH, BAL, NOTE] = ['n', 'fn', 'ln', 'ph', 'bal', 'note'].map(by);
  const out = [];
  for (const row of P.raw.slice(P.hdr + 1)) {
    const v = (i) => fixIsoDate(cell(dateCell((row || [])[i])));
    let n = N.map(v).filter(Boolean).join(' '); if (!n) n = [...FN, ...LN].map(v).filter(Boolean).join(' ');
    if (!n || TOTAL_RE.test(n)) continue;
    const bs = BAL.map(v).find(Boolean) || '';
    out.push({ n, ph: PH.map(v).find(Boolean) || '', bal: bs && /\d/.test(bs) ? r2(num(bs)) : null, note: NOTE.map(v).filter(Boolean).join(' · ') });
  }
  return out;
}
// תאריך בקובץ: אובייקט Date או מחרוזת ISO (״2026-12-06T00:00:00.000״) — נשמר כתאריך רגיל 06.12.2026
const dateCell = (x) => x instanceof Date && !isNaN(x) ? x.toISOString() : x;
const ISO_T = /^(\d{4})-(\d{2})-(\d{2})T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?$/;
export const fixIsoDate = (t) => { const m = String(t).trim().match(ISO_T); if (!m) return t; if (!m[6]) return `${m[3]}.${m[2]}.${m[1]}`;
  const d = new Date(String(t).trim()); if (isNaN(d)) return t; const [y, mo, da] = d.toLocaleDateString('sv-SE', { timeZone: 'Asia/Jerusalem' }).split('-'); return `${da}.${mo}.${y}`; };
const totals = (rows) => { const k = rows.filter(x => x.bal != null); return { count: rows.length, known: k.length, total: r2(k.reduce((s, x) => s + x.bal, 0)) }; };

// ---- חלון ההעלאה (מסך הפיצול וגם ״ניהול גבייה יומית״) ----
export function openSpecialUpload({ date, splitId, prev, onDone }) {
  style();
  const opId = uid(); let P = null, file = '', busy = false;
  const s = openSheet(`<div class="hd"><h2>${prev && prev.file ? 'החלפת קובץ' : 'העלאת קובץ'} · גביות מיוחדות בכרטיס</h2><button class="x" data-close aria-label="סגירה">×</button></div>
    <p class="small muted">רשימת מעקב לתאריך ${esc(dmy(date))}: לקוחות שניתקו קשר ואינם משלמים. הרשימה לא משנה את סכום האיסוף, את מה שנאסף או את חשבון הגובה.${prev && prev.file ? ` הקובץ הנוכחי (${esc(prev.file)}, ${prev.count} רשומות) יוחלף רק אחרי ״שמור רשימה״.` : ''}</p>
    <input type="file" id="spx-f" accept="${ACCEPT}" hidden><button class="btn xl" type="button" id="spx-pick">בחר קובץ גביות מיוחדות</button>
    <div id="spx-st"></div><div id="spx-body"></div>`);
  const st = (cls, h) => { $('#spx-st', s.el).innerHTML = h ? `<div class="note ${cls}" role="${cls === 'err' ? 'alert' : 'status'}">${h}</div>` : ''; };
  const body = $('#spx-body', s.el);
  const draw = () => {
    const rows = rowsOf(P), T = totals(rows), unk = P.cols.filter(c => !c.f && (c.h || c.sample));
    const nameOk = P.cols.some(c => ['n', 'fn', 'ln'].includes(c.pick || c.f));
    body.innerHTML = `<div class="small"><b>${esc(file)}</b> · נקלטו <b id="spx-cnt">${T.count}</b> רשומות · יתרות ידועות <b id="spx-tot">${money(T.total)}</b>${T.count - T.known ? ` · ${T.count - T.known} בלי יתרה (״לא צוין״)` : ''}</div>
      ${unk.length ? `<div class="note warn small" id="spx-unk">${unk.length === 1 ? 'עמודה אחת לא זוהתה' : unk.length + ' עמודות לא זוהו'} — בחר לאיזה שדה היא שייכת (או ״לא לשמור״) לפני השמירה.</div>` : ''}
      <details ${unk.length ? 'open' : ''}><summary class="small">העמודות בקובץ ולאיזה שדה כל אחת שייכת</summary><div class="spm">${P.cols.filter(c => c.h || c.sample).map(c => `<div class="r ${!c.f ? 'u' : ''}"><div class="h">${esc(c.h || 'עמודה ' + (c.i + 1))}${c.sample ? `<small>לדוגמה: ${esc(c.sample.slice(0, 40))}</small>` : ''}</div>
        <select class="in" data-spcol="${c.i}">${!c.f && !c.pick ? '<option value="" selected>— לא זוהתה, בחר —</option>' : ''}${FIELDS.map(([k, l]) => `<option value="${k}" ${(c.pick || c.f) === k ? 'selected' : ''}>${l}</option>`).join('')}</select></div>`).join('')}</div></details>
      ${rows.length ? `<div class="tbl-wrap" style="max-height:36vh;overflow:auto"><table><thead><tr><th>#</th><th>שם</th><th>טלפון</th><th>יתרה</th><th>הערה</th></tr></thead><tbody>${rows.slice(0, 200).map((x, i) => `<tr><td>${i + 1}</td><td>${esc(x.n)}</td><td dir="ltr">${esc(x.ph)}</td><td>${x.bal == null ? 'לא צוין' : money(x.bal)}</td><td>${esc(x.note)}</td></tr>`).join('')}</tbody></table></div>` : ''}
      <button class="btn xl" type="button" id="spx-save" style="margin-top:10px" ${rows.length && nameOk && !unk.some(c => !c.pick) ? '' : 'disabled'}>${!nameOk ? 'בחר את עמודת השם כדי לשמור' : unk.some(c => !c.pick) ? 'בחר שדה לכל עמודה שלא זוהתה' : `שמור רשימה (${T.count} לקוחות)`}</button>`;
    $$('[data-spcol]', body).forEach(sel => sel.onchange = () => { const c = P.cols[+sel.dataset.spcol]; c.pick = sel.value || null; if (c.f && sel.value !== c.f) { c.pick = sel.value; } draw(); });
    const b = $('#spx-save', body); if (b) b.onclick = async () => {
      if (busy) return; busy = true; b.disabled = true; b.textContent = 'שומר…';
      try {
        const cols = P.cols.filter(c => c.h || c.sample).map(c => ({ h: c.h, f: c.pick || c.f }));
        const out = await save('POST', '/api/specials', { date, splitId: splitId || null, file, rows: rowsOf(P), cols, opId }, { queue: false, label: 'גביות מיוחדות' });
        s.close(); toast(`נשמרה רשימת גביות מיוחדות · ${out.count} לקוחות · ${fmt(out.total)} ₪`); onDone && onDone(out);
      } catch (e) { busy = false; st('err', esc(e.network ? 'אין קליטה — לחץ שוב. הרשימה הקודמת נשארה כמו שהייתה.' : e.message + ' — הרשימה הקודמת נשארה כמו שהייתה.')); draw(); }
    };
  };
  $('#spx-pick', s.el).onclick = () => $('#spx-f', s.el).click();
  $('#spx-f', s.el).onchange = async (e) => {
    const f = e.target.files && e.target.files[0]; e.target.value = ''; if (!f) return;
    st('info', 'קורא את הקובץ…'); body.innerHTML = '';
    try {
      const tables = await readTables(f); const p = parseSpecial(tables);
      if (!p) { P = null; return st('err', 'לא מצאתי בקובץ שורת כותרות עם עמודת שם (״שם״, ״שם הלקוח״, ״שם פרטי״ / ״שם משפחה״). בדוק שזה קובץ הגביות המיוחדות ושיש בו כותרות, ונסה שוב. הרשימה הקודמת נשארה כמו שהייתה.'); }
      P = p; file = f.name; st('', ''); draw();
      if (!rowsOf(P).length) st('warn', 'לא נמצאו שורות עם שם לקוח מתחת לכותרות. בדוק את בחירת העמודות.');
    } catch (x) { P = null; st('err', 'לא הצלחתי לקרוא את הקובץ: ' + esc(x && x.message || '') + '. שמור אותו מחדש כאקסל (xlsx) ונסה שוב. הרשימה הקודמת נשארה כמו שהייתה.'); }
  };
  return s;
}

// ---- מסך עריכת הפיצול: שני כרטיסי העלאה מתחת לתאריך ולכותרת, מעל טבלת הלקוחות ----
R.splitUploads = {
  html(a) {
    style();
    const n = (a.records || []).filter(r => r && (r.n || num(r.a))).length, F = a.impFile;
    return `<div class="sp-ups" id="sp-ups">
      <div class="card" id="spu-daily"><h3>איסוף יומי</h3>
        <div class="sp-f">${F ? `קובץ: <b data-spu-dfile>${esc(F.name || '')}</b> · נקלטו <b>${F.n}</b> רשומות${F.at ? ` · ${esc(when(F.at))}` : ''}` : n ? `<span class="muted">${n} רשומות בטבלה (שם הקובץ לא נשמר)</span>` : '<span class="muted">עוד לא נטען קובץ</span>'}</div>
        <button class="btn" type="button" data-spu-daily>${F || n ? 'החלפת קובץ' : 'קליטה מקובץ אקסל'}</button></div>
      <div class="card sp-amber" id="spu-special"><h3>גביות מיוחדות בכרטיס <span class="small muted">(רשות)</span></h3>
        <div class="sp-f" data-spu-sinfo><span class="muted">טוען…</span></div>
        <button class="btn ghost" type="button" data-spu-special>העלאת קובץ גביות מיוחדות</button>
        <div class="small muted">נשמר מיד, בנפרד מהפיצול. לא משנה את סכום האיסוף או את חשבון הגובים.</div></div></div>`;
  },
  bind(view, a, runDaily, onSaved) {
    let cur = null;
    const paint = (S) => { cur = S; const el = $('[data-spu-sinfo]', view), b = $('[data-spu-special]', view); if (!el || !b) return;
      el.innerHTML = S && S.file ? `קובץ: <b data-spu-sfile>${esc(S.file)}</b> · נקלטו <b data-spu-scount>${S.count}</b> רשומות · יתרות ידועות <b>${money(S.total)}</b>` : '<span class="muted">לא הועלה קובץ לתאריך הזה</span>';
      b.textContent = S && S.file ? 'החלפת קובץ' : 'העלאת קובץ גביות מיוחדות'; };
    const load = () => { if (!/^\d{4}-\d{2}-\d{2}$/.test(a.date || '')) return paint(null); get('/api/specials?date=' + encodeURIComponent(a.date)).then(paint).catch(() => paint(null)); };
    load();
    const d = $('[data-spu-daily]', view); if (d) d.onclick = runDaily;
    const sp = $('[data-spu-special]', view); if (sp) sp.onclick = () => {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(a.date || '')) return toast('בחר קודם תאריך לפיצול');
      openSpecialUpload({ date: a.date, splitId: a.id || null, prev: cur, onDone: (S) => { paint(S); if (onSaved) onSaved(S); } });
    };
  },
};

// ---- ״ניהול גבייה יומית״: המקטע מתחת לסיכום היום ----
const openSt = new Map(); // מצב קיפול לכל תאריך בזמן השהות במסך (עדכון חי לא סוגר / פותח מחדש)
export function specialSectionHTML(S, date) {
  style();
  if (!S || !S.count) return `<div class="card spx-empty" id="spx"><span class="t">גביות מיוחדות בכרטיס</span><span class="small muted">אין קובץ ל־${esc(dmy(date))}</span><button class="btn sm ghost" type="button" data-spx-up>העלאת קובץ גביות מיוחדות</button></div>`;
  const open = openSt.has(date) ? openSt.get(date) : true;
  // ״איחוד שורות״ שנעשה בעריכת הפיצול: חובות של אותו לקוח (mg) מוצגים כשורה אחת — סכום היתרות וכל ההערות
  const G = []; const at = new Map();
  for (const x of S.rows) { if (x.mg && at.has(x.mg)) { G[at.get(x.mg)].push(x); continue; } if (x.mg) at.set(x.mg, G.length); G.push([x]); }
  const rows = G.map(g => { const k = g.filter(x => x.bal != null), notes = [...new Set(g.map(x => String(x.note || '').trim()).filter(Boolean))];
    return { n: g[0].n, ph: (g.find(x => x.ph) || {}).ph || '', bal: k.length ? r2(k.reduce((s, x) => s + x.bal, 0)) : null, note: notes.join(' · '), n2: g.length,
      sub: [...new Set(g.map(x => String(x.c || '').trim()).filter(Boolean))].join(', '), t: (g.find(x => x.t) || {}).t || '', h: g.some(x => x.h === 'קשה') ? 'קשה' : (g.find(x => x.h) || {}).h || '' }; });
  return `<details class="card spx" id="spx" ${open ? 'open' : ''}><summary><span class="spx-t">גביות מיוחדות בכרטיס</span><span class="spx-n"><b data-spx-count>${S.count}</b> לקוחות · יתרות ידועות <b data-spx-total>${money(S.total)}</b>${S.unknown ? ` · ${S.unknown} בלי יתרה` : ''}</span></summary>
    <div class="spx-b"><table><thead><tr><th>שם</th><th>טלפון</th><th>יתרת חוב</th><th>הערה</th></tr></thead><tbody>${rows.map(x => `<tr><td class="nm">${esc(x.n)}${x.n2 > 1 ? ` <span class="pill acc">${x.n2} חובות</span>` : ''}${x.sub || x.t || x.h ? `<span class="sub">${[x.sub && 'גובה: ' + esc(x.sub), x.t && 'שעה ' + esc(x.t), x.h && esc(x.h)].filter(Boolean).join(' · ')}</span>` : ''}</td>
      <td data-l="טלפון">${x.ph ? `<a class="ph" href="tel:${esc(String(x.ph).replace(/[^\d+]/g, ''))}">${esc(phShow(x.ph) || x.ph)}</a>` : '<span class="muted">—</span>'}</td>
      <td class="a ${x.bal == null ? 'u' : ''}" data-l="יתרת חוב">${x.bal == null ? 'לא צוין' : money(x.bal)}</td><td data-l="הערה">${x.note ? esc(x.note) : '<span class="muted">—</span>'}</td></tr>`).join('')}</tbody></table>
    <div class="spx-ft"><span>קובץ: ${esc(S.file || '')} · הועלה ${esc(when(S.at))}${S.by ? ' · ' + esc(S.by) : ''}</span><span>לא נכלל בסכום האיסוף ובחשבון הגובים</span><button class="btn sm ghost" type="button" data-spx-up>החלפת קובץ</button></div></div></details>`;
}
export function bindSpecialSection(view, S, date, redraw) {
  const d = $('#spx', view); if (d && d.tagName === 'DETAILS') d.addEventListener('toggle', () => openSt.set(date, d.open));
  $$('[data-spx-up]', view).forEach(b => b.onclick = () => openSpecialUpload({ date, prev: S, onDone: () => redraw() }));
}
