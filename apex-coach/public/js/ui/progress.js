// לשונית ״התקדמות״: התמדה, מגמה לכל תרגיל, שיאים (נמדד מול אומדן), סטים לכל שריר, אירובי, משקל גוף, סיכום שבועי ומאמן.
import { setsOfSession } from '../store.js';
import { S, today, weekStats, exposures, prs, bodyWeekly, addBody, setKV, planAt, moveDay, saveProfile, previewPlan, doneSessions } from '../store.js';
import { ACT, UI, h, sheet, closeSheet, toast, whyBtn, confirmChanges, units, showWhy } from './common.js';
import { EX, MUSCLES } from '../engine/exercises.js';
import { diffPlans, GOALS } from '../engine/plan.js';
import { weekStart, addDays, fmtDate, toUnit, unitLabel, e1rm, fromUnit } from '../engine/util.js';
import { answer, weeklySummaryText, coachContext } from '../engine/coach.js';
import { perfScore } from '../engine/progression.js';
import { ensureRegistered, account } from '../db.js';

export function renderProgress() {
  const ws = weekStart(today()); const weeks = [...Array(8)].map((_, i) => weekStats(addDays(ws, -7 * (7 - i))));
  const cur = weeks[weeks.length - 1]; const plan = planAt(today());
  const exIds = [...new Set(doneSessions().flatMap((s) => (s.exercises || []).filter((e) => !e.skipped).map((e) => e.exId)))].filter((id) => exposures(id).length);
  if (!UI.progEx || !exIds.includes(UI.progEx)) UI.progEx = exIds[0];
  const pr = prs(); const u = units(); const U = unitLabel(u);
  const hideBody = S.settings.hideBody;
  const hist = doneSessions().sort((a, b) => b.startedAt - a.startedAt);
  return `<h2 style="margin:4px 0 8px">ההתקדמות שלי</h2>
  <div class="card" id="history"><h3>היסטוריית אימונים</h3>${hist.length ? hist.slice(0, UI.histAll ? 500 : 8).map((x) => `<button class="opt" data-act="sesView" data-id="${x.id}" style="margin:6px 0"><b>${fmtDate(x.date)} · ${h(x.name)}</b><small>${x.status === 'done' ? 'הושלם' : 'הושלם חלקית'} · ${setsOfSession(x.id).filter((y) => y.type !== 'warmup').length} סטים</small></button>`).join('') + (hist.length > 8 && !UI.histAll ? '<button class="btn sm" data-act="histAll">כל האימונים</button>' : '') : '<p class="muted small">עוד אין אימונים שהושלמו.</p>'}</div>
  <div class="card"><h3>התמדה — 8 שבועות</h3><div class="kpis"><div class="kpi"><b>${cur.done + cur.partial}/${cur.planned}</b><span class="small">השבוע</span></div><div class="kpi"><b>${weeks.reduce((a, w) => a + w.done + w.partial, 0)}</b><span class="small">אימונים ב־8 שבועות</span></div><div class="kpi"><b>${streak(weeks)}</b><span class="small">שבועות רצופים</span></div></div>
    ${barsChart(weeks.map((w) => ({ l: fmtDate(w.ws).split(' ')[1], v: w.done + w.partial, max: Math.max(1, w.planned), skip: w.skipped })))}
    <p class="tiny muted">אימון שדולג לא נספר. אימון חלקי נספר, ותרגילים שלא בוצעו בו לא נספרים.</p>
    <button class="btn sm" data-act="weekSummary">סיכום השבוע</button></div>
  <div class="card"><h3>מגמה בתרגיל</h3>${exIds.length ? `<select data-chg="progEx" aria-label="בחירת תרגיל">${exIds.map((id) => `<option value="${id}" ${id === UI.progEx ? 'selected' : ''}>${h(EX[id].he)}</option>`).join('')}</select>${exChart(UI.progEx)}` : '<p class="muted">אחרי האימון הראשון יופיע כאן גרף לכל תרגיל.</p>'}</div>
  <div class="card"><h3>שיאים אישיים</h3>${Object.keys(pr).length ? `<table class="vol"><thead><tr><th>תרגיל</th><th>שיא שנמדד</th><th>אומדן 1RM</th></tr></thead><tbody>${Object.entries(pr).map(([id, r]) => `<tr><td>${h(EX[id].he)}</td><td><b>${prText(id, r.best, u, U)}</b><div class="tiny muted">${fmtDate(r.best.date)}</div></td><td>${r.est ? `~${toUnit(r.est.v, u)} ${U}<div class="tiny muted">אומדן מ־${r.est.from}</div>` : '—'}</td></tr>`).join('')}</tbody></table><p class="tiny muted">״שיא שנמדד״ = מה שבוצע בפועל. ״אומדן״ = חישוב משוער מסט של עד 12 חזרות, לא בדיקה.</p>` : '<p class="muted">עוד אין שיאים.</p>'}</div>
  <div class="card"><h3>סטים השבוע לכל שריר</h3><table class="vol"><thead><tr><th>שריר</th><th>בוצע ישיר</th><th>עקיף</th><th>מתוכנן</th></tr></thead><tbody>${Object.entries(cur.muscles).filter(([m, v]) => v.direct || v.indirect || plan.volume[m].direct).map(([m, v]) => `<tr><td>${MUSCLES[m]}</td><td><b>${v.direct}</b></td><td>${v.indirect}</td><td>${plan.volume[m].direct}</td></tr>`).join('')}</tbody></table>${whyBtn('volume')}</div>
  <div class="card"><h3>אירובי</h3><p>${cur.cardio ? `${cur.cardio} דקות השבוע` : 'לא נרשם אירובי השבוע'}${weeks.some((w) => w.cardio) ? ` · ${weeks.reduce((a, w) => a + w.cardio, 0)} דקות ב־8 שבועות` : ''}</p></div>
  ${S.profile.trackWeight ? bodyCard(hideBody, u, U) : ''}
  <p class="small muted">שאלות על האימונים? הכפתור ״שאל את המאמן״ זמין בכל מסך.</p>`;
}
// שבוע שכולו מנוחה מתוכננת לא שובר את הרצף
const streak = (weeks) => { let n = 0; for (let i = weeks.length - 1; i >= 0; i--) { if (weeks[i].done + weeks[i].partial > 0) n++; else if (weeks[i].rested && !weeks[i].planned) continue; else if (i < weeks.length - 1) break; } return n; };
function prText(id, b, u, U) { const ex = EX[id]; if (b.seconds != null) return `${b.seconds} שנ׳`; if (b.assist != null) return `סיוע ${toUnit(b.assist, u)} ${U} × ${b.reps}`; if (b.weight == null) return `${b.reps} חזרות`; return `${toUnit(b.weight, u)} ${U}${ex.load === 'perHand' ? ' ליד' : ''} × ${b.reps}`; }
function barsChart(items) {
  const W = 300, H = 120, bw = W / items.length;
  return `<div class="chart"><svg viewBox="0 0 ${W} ${H + 18}" role="img" aria-label="אימונים בכל שבוע">${items.map((it, i) => { const hh = (it.v / Math.max(it.max, it.v)) * H; return `<rect x="${i * bw + 6}" y="${H - (H)}" width="${bw - 12}" height="${H}" rx="4" fill="var(--surface2)"/><rect x="${i * bw + 6}" y="${H - hh}" width="${bw - 12}" height="${hh}" rx="4" fill="var(--acc)"/><text x="${i * bw + bw / 2}" y="${H + 13}" text-anchor="middle">${it.l}</text>`; }).join('')}</svg></div>`;
}
function exChart(id) {
  const ex = EX[id]; const exps = exposures(id).slice(0, 12).reverse(); const u = units();
  const pts = exps.map((e) => {
    const w = e.sets;
    if (ex.load === 'assisted') return { d: e.date, a: Math.min(...w.map((s) => s.assist)), b: null };
    if (['bodyweight', 'band'].includes(ex.load)) return { d: e.date, a: Math.max(...w.map((s) => s.reps)), b: null };
    if (ex.load === 'timed') return { d: e.date, a: Math.max(...w.map((s) => s.seconds)), b: null };
    return { d: e.date, a: Math.max(...w.map((s) => s.weight || 0)), b: Math.max(...w.map((s) => e1rm(s.weight || 0, s.reps || 0))) };
  });
  if (!pts.length) return '';
  const vals = pts.flatMap((p) => [p.a, p.b]).filter((v) => v != null); const mn = Math.min(...vals), mx = Math.max(...vals); const W = 300, H = 130;
  const x = (i) => (pts.length === 1 ? W / 2 : 16 + (i * (W - 32)) / (pts.length - 1)); const y = (v) => H - 10 - ((v - mn) / (mx - mn || 1)) * (H - 30);
  const path = (k) => pts.map((p, i) => (p[k] == null ? '' : `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p[k]).toFixed(1)}`)).join('');
  const lbl = ex.load === 'assisted' ? `סיוע מינימלי (${unitLabel(u)}) — ירידה היא התקדמות` : ['bodyweight', 'band'].includes(ex.load) ? 'חזרות מרביות בסט' : ex.load === 'timed' ? 'שניות' : `משקל הסט הכבד (${unitLabel(u)})`;
  const last = exps[exps.length - 1], prev = exps[exps.length - 2];
  const diff = prev ? perfScore(ex, last.sets) - perfScore(ex, prev.sets) : 0;
  return `<div class="chart"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="גרף ${h(ex.he)}"><line x1="0" y1="${H - 10}" x2="${W}" y2="${H - 10}" class="ax"/>
    <path d="${path('a')}" class="ln"/>${pts.some((p) => p.b != null) ? `<path d="${path('b')}" class="ln2"/>` : ''}${pts.map((p, i) => `<circle cx="${x(i)}" cy="${y(p.a)}" r="3"/>`).join('')}
    <text x="4" y="12">${toUnit(mx, ex.load === 'timed' || ['bodyweight', 'band'].includes(ex.load) ? 'kg' : u)}</text><text x="4" y="${H - 14}">${toUnit(mn, ex.load === 'timed' || ['bodyweight', 'band'].includes(ex.load) ? 'kg' : u)}</text></svg></div>
    <p class="tiny muted">קו מלא: ${lbl} (נמדד). ${pts.some((p) => p.b != null) ? 'קו מקווקו: אומדן 1RM.' : ''}</p>
    ${prev ? `<p class="small">${diff > 0 ? '▲ שיפור לעומת הפעם הקודמת' : diff < 0 ? '▼ ירידה לעומת הפעם הקודמת — טבעי מדי פעם' : 'יציב לעומת הפעם הקודמת'} (${fmtDate(prev.date)} ← ${fmtDate(last.date)})</p>` : ''}`;
}
function bodyCard(hide, u, U) {
  const wk = bodyWeekly().slice(-6);
  return `<div class="card"><div class="row between"><h3>משקל גוף</h3><button class="btn sm" data-act="toggleBody">${hide ? 'הצג' : 'הסתר'}</button></div>
  ${hide ? '<p class="small muted">המדדים מוסתרים.</p>' : `<div class="row"><input type="number" step="0.1" inputmode="decimal" id="bwIn" placeholder="משקל היום (${U})" aria-label="משקל היום"><button class="btn" data-act="bwSave">שמירה</button></div>
  ${wk.length ? `<table class="vol" style="margin-top:8px"><thead><tr><th>שבוע</th><th>ממוצע</th><th>מדידות</th></tr></thead><tbody>${wk.map((w) => `<tr><td>${fmtDate(w.week)}</td><td><b>${toUnit(w.avg, u)} ${U}</b></td><td>${w.n} ${w.n === 1 ? 'מדידה' : 'מדידות'}</td></tr>`).join('')}</tbody></table>` : ''}
  <p class="tiny muted">הממוצע מחושב רק מהימים שנמדדו בפועל. שקילה בודדת לא משנה את התוכנית.${S.profile.goal === 'cut' ? ' בחיטוב כדאי לבדוק את הממוצע השבועי לצד מגמת הכוח בגרף שלמעלה.' : ''}</p>`}</div>`;
}
function coachCard() {
  const log = UI.chat || (UI.chat = []);
  return `<div class="card"><h3>המאמן</h3><p class="small muted">עונה מתוך הפרופיל והיומן שלך. כל שינוי מוצע מוצג לאישור לפני שהוא מתבצע.</p>
  <div class="chips">${['למה בחרת לי את התרגיל הזה?', 'למה המשקל נשאר זהה?', 'איך אספיק היום בחצי שעה?', 'כמה סטים אני עושה לחזה?', 'פספסתי אימון'].map((q) => `<button class="chip" data-act="askQ" data-q="${h(q)}">${h(q)}</button>`).join('')}</div>
  <div class="chat" style="margin-top:10px">${log.map((m) => `<div class="msg ${m.me ? 'me' : 'bot'}">${h(m.text)}${m.proposal ? `<div style="margin-top:8px"><button class="btn sm pri" data-act="propOpen" data-i="${log.indexOf(m)}">לראות את השינוי ולאשר</button></div>` : ''}${m.topic ? `<div>${whyBtn(m.topic)}</div>` : ''}</div>`).join('')}</div>
  <div class="row" style="margin-top:8px"><input type="text" id="coachIn" placeholder="שאלה למאמן…" aria-label="שאלה למאמן"><button class="btn pri" data-act="askSend">שליחה</button></div>
  ${S.coachOn ? '<p class="tiny muted">מאמן מורחב פעיל: שאלות שאין להן תשובה מובנית נשלחות לשרת עם סיכום הפרופיל והיומן.</p>' : ''}</div>`;
}

ACT.histAll = () => { UI.histAll = true; UI.rerender(); };
ACT.progEx = (el) => { UI.progEx = el.value; UI.rerender(); };
ACT.toggleBody = async () => { await setKV('settings', { ...S.settings, hideBody: !S.settings.hideBody }); UI.rerender(); };
ACT.bwSave = async () => { const v = document.getElementById('bwIn').value; if (!v) return; await addBody(today(), fromUnit(v, units())); UI.rerender(); toast('נשמר'); };
ACT.weekSummary = () => {
  const ws = weekStart(today());
  sheet('סיכום השבוע', `<p style="white-space:pre-line">${h(weeklySummaryText(ws))}</p>${whyBtn('deload', 'על מה זה נשען?')}`);
};
async function ask(q) {
  if (!q.trim()) return;
  UI.chat.push({ me: true, text: q });
  let r = answer(q);
  if (!r && S.coachOn && navigator.onLine) {
    try {
      await ensureRegistered();
      const acc = await account();
      const res = await fetch('/api/coach', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${acc.userId}.${acc.token}` }, body: JSON.stringify({ question: q, context: coachContext() }) });
      if (res.ok) { const j = await res.json(); if (j.answer) r = { text: j.answer }; }
    } catch { /* נופלים לתשובה הבסיסית */ }
  }
  if (!r) r = { text: 'עדיין אין לי תשובה מובנית לשאלה הזו. אפשר לשאול למשל: ״למה בחרת לי את התרגיל X?״, ״למה המשקל נשאר זהה בלחיצת חזה?״, ״יש לי רק 25 דקות היום״, ״אני עייף/ה, צריך שבוע קל?״, ״אני רוצה לעבור לחיטוב״.' };
  UI.chat.push({ text: r.text, proposal: r.proposal, topic: r.topic });
  UI.rerender();
}
ACT.askQ = (el) => ask(el.dataset.q);
ACT.askSend = () => { const i = document.getElementById('coachIn'); const q = i.value; i.value = ''; ask(q); };
document.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.id === 'coachIn') ACT.askSend(); });
ACT.propOpen = (el) => {
  const p = UI.chat[Number(el.dataset.i)].proposal;
  if (p.type === 'goal') {
    const np = { ...structuredClone(S.profile), goal: p.goal }; const ws = addDays(weekStart(today()), 7);
    return confirmChanges(p.title + ' — מה ישתנה בשבוע הבא', diffPlans(planAt(ws), previewPlan(np, ws)), 'לאשר מהשבוע הבא', async () => { await saveProfile(np, ws); toast('המטרה תתחלף מהשבוע הבא'); });
  }
  if (p.type === 'deload') { return ACT.deloadOpen(); }
  confirmChanges(p.title, p.lines, 'לאשר', async () => {
    if (p.type === 'shorten') { UI.todayShort = p.minutes; UI.tab = 'today'; }
    if (p.type === 'move') await moveDay(p.from, p.to);
    if (p.type === 'swapPlan') { const ov = structuredClone(S.overrides); ov[p.templateId] = { ...(ov[p.templateId] || {}), [p.key]: p.exId }; await setKV('overrides', ov); }
    toast('השינוי בוצע');
  });
};
void closeSheet; void showWhy; void GOALS;
