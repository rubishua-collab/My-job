// מסך ״האימון שלי היום״: מה עושים היום, מה בוצע בפעם הקודמת, והתאמות למצבים שקורים בחיים.
import { S, today, plannedFor, planAt, activeSession, sessionsOn, missedThisWeek, freeDaysForMove, skipDay, moveDay, clearOverride, exposures, targetFor,
  startSession, eqFor, fatigueCheck, setKV, setsOfSession, deloadOn, weekStats, doneSessions } from '../store.js';
import { ACT, UI, h, sheet, closeSheet, toast, whyBtn, confirmChanges, setText, restText, effortText, units } from './common.js';
import { EX, MUSCLES } from '../engine/exercises.js';
import { shortenTemplate, adaptToEquipment, templateMinutes, itemSeconds, WARMUP_SEC } from '../engine/plan.js';
import { fmtDate, addDays, weekStart, DAYS_HE, toUnit, unitLabel, fmtMin } from '../engine/util.js';
import { renderWorkout } from './workout.js';

export function renderToday() {
  const act = activeSession();
  if (act) return renderWorkout(act);
  const d = today(); const p = plannedFor(d); const out = [];
  const doneToday = sessionsOn(d).filter((s) => s.status !== 'active');
  out.push(`<p class="muted small" style="margin:0">${fmtDate(d)}</p>`);
  // אימון שפוספס
  for (const m of missedThisWeek(d)) {
    out.push(`<div class="card"><h3>פספסת את ״${h(m.template.name)}״ ב${fmtDate(m.date)}</h3>
      <p class="small muted">אפשר לדלג או להזיז ליום פנוי השבוע. לא נעמיס שני אימונים מלאים על אותו יום, וימי המנוחה הקבועים נשארים פנויים.</p>
      <div class="row wrap"><button class="btn sm" data-act="missMove" data-date="${m.date}">להזיז ליום אחר</button><button class="btn sm" data-act="missSkip" data-date="${m.date}">לדלג</button></div></div>`);
  }
  const fc = fatigueCheck();
  if (fc.suggest && !S.deload) out.push(`<div class="card"><h3>אולי הגיע הזמן לשבוע קל יותר</h3><p class="small">בשני האימונים האחרונים היו ירידות בביצועים (${fc.sessions.map((s) => `${s.declines} תרגילים ב־${fmtDate(s.date)}`).join(', ')}), ודיווחת על עייפות גבוהה (${fc.sessions.map((s) => s.fatigue).join(', ')} מתוך 5).</p><button class="btn sm" data-act="deloadOpen">לראות אפשרויות</button> ${whyBtn('deload')}</div>`);
  const dl = deloadOn(d);
  if (dl) out.push(`<div class="note info">שבוע הורדת עומס עד ${fmtDate(dl.end)} (${{ volume: 'נפח מופחת', light: 'משקלים קלים יותר', rest: 'שבוע מנוחה' }[dl.mode]}). אחריו חוזרים לתוכנית עם אותם משקלים מלפני ההורדה. <button class="why" data-act="deloadEnd">לסיים עכשיו</button></div>`);

  if (doneToday.length) {
    const s = doneToday[doneToday.length - 1]; const sets = setsOfSession(s.id).filter((x) => x.type !== 'warmup');
    out.push(`<div class="card"><span class="pill ok">בוצע ונשמר</span><h2 style="margin-top:6px">${h(s.name)}</h2><p class="small muted">${s.status === 'partial' ? 'נסגר כאימון חלקי · ' : ''}${sets.length} סטים · ${fmtMin((s.endedAt - s.startedAt) / 1000)} דקות</p>
      ${s.status === 'partial' ? '<button class="btn sm" data-act="resumeSes" data-id="' + s.id + '">להמשיך מאותה נקודה</button>' : ''}
      <button class="btn sm" data-act="showSummary" data-id="${s.id}">מה בפעם הבאה?</button></div>`);
  }
  if (!p || ['skipped', 'movedOut', 'deloadRest'].includes(p.status)) {
    const next = nextPlanned(d);
    out.push(`<div class="card"><h2>היום יום מנוחה</h2><p class="muted">${p && p.status === 'skipped' ? 'האימון של היום סומן כדילוג. ' : ''}${p && p.status === 'movedOut' ? `האימון של היום הוזז ל${fmtDate(p.to)}. ` : ''}${p && p.status === 'deloadRest' ? 'שבוע מנוחה. ' : ''}${next ? `האימון הבא: ${h(next.p.template.name)} ב${fmtDate(next.date)}.` : ''}</p>
      ${p && ['skipped', 'movedOut'].includes(p.status) ? `<button class="btn sm" data-act="undoOverride" data-date="${d}">ביטול ${p.status === 'skipped' ? 'הדילוג' : 'ההזזה'}</button>` : ''}
      <button class="btn" data-act="trainAnyway">להתאמן בכל זאת</button></div>`);
    out.push(weekStrip(d));
    return out.join('');
  }
  if (doneToday.length) { out.push(weekStrip(d)); return out.join(''); }
  const t = p.template; const loc = UI.todayLoc || t.loc;
  const view = todayItems(t, loc);
  out.push(`<div class="card"><p class="small muted" style="margin:0">האימון שלי היום${p.status === 'movedIn' ? ` · הוזז מ${fmtDate(p.from)}` : ''}${dl ? ' · שבוע הורדת עומס' : ''}</p>
    <h2 style="margin:2px 0">${h(t.name)}</h2>
    <p class="muted" style="margin:0 0 10px">כ־${fmtMin(view.estSec)} דקות · ${loc === 'home' ? 'בבית' : 'בחדר כושר'}${t.cardioMin && !UI.todayShort ? ` · כולל ${t.cardioMin} דק׳ אירובי` : ''}${t.adaptation ? ' · שבוע הסתגלות' : ''}</p>
    <button class="btn pri big" data-act="startWorkout">התחל אימון</button>
    <div class="row wrap" style="margin-top:10px">
      <button class="btn sm" data-act="shortOpen">⏱ יש לי פחות זמן</button>
      <button class="btn sm" data-act="locOpen">📍 מתאמן/ת במקום אחר</button>
      <button class="btn sm" data-act="moveToday">↔ להזיז / לדלג</button>
    </div>
    ${UI.todayShort ? `<div class="note info">גרסה מקוצרת ל־${UI.todayShort} דקות. ירד: ${view.dropped.map((x) => h(EX[x.exId].he)).join(', ') || 'שום תרגיל'}${t.cardioMin ? ', האירובי' : ''}. <button class="why" data-act="shortClear">חזרה לאימון המלא</button></div>` : ''}
    ${view.changes && view.changes.length ? `<div class="note info">ציוד אחר להיום: ${view.changes.map((c) => c.to ? `${h(EX[c.from].he)} ← ${h(EX[c.to].he)}` : `${h(EX[c.from].he)} ירד`).join(' · ')}. השבוע עצמו לא משתנה. <button class="why" data-act="locClear">ביטול</button></div>` : ''}
  </div>`);
  out.push(`<div class="card"><h3>התכנון להיום</h3>${view.items.map((it, i) => exPreview(it, i, loc)).join('')}
    ${t.cardioMin && !UI.todayShort ? `<div class="exRow"><div class="exNum">🚶</div><div class="grow"><b>אירובי ${t.cardioMin} דקות</b><div class="small muted">${h(cardioName())} בסוף האימון</div></div></div>` : ''}
    <div class="row wrap">${whyBtn('plan_goal', 'למה האימון בנוי כך?')}${whyBtn('rest', 'למה זמני המנוחה האלה?')}</div></div>`);
  out.push(weekStrip(d));
  return out.join('');
}
function cardioName() { return { walk: 'הליכה מהירה', bike: 'אופניים', run: 'ריצה קלה', row: 'חתירה', elliptical: 'אליפטיקל', none: 'אירובי לבחירה' }[S.profile.cardioType || 'none']; }
function nextPlanned(d) { for (let i = 1; i <= 14; i++) { const x = addDays(d, i); const p = plannedFor(x); if (p && ['planned', 'movedIn'].includes(p.status)) return { date: x, p }; } return null; }

export function todayItems(t, loc) {
  let items = t.items; let changes = null; let dropped = []; let estSec = t.estSec;
  if (loc !== t.loc) { const a = adaptToEquipment(items, S.profile, eqFor(loc)); items = a.items; changes = a.changes; }
  if (UI.todayShort) { const sh = shortenTemplate({ ...t, items }, UI.todayShort, S.profile, S.settings); items = sh.items; dropped = sh.dropped; estSec = sh.estSec; }
  else if (changes) estSec = WARMUP_SEC + items.reduce((s, it) => s + itemSeconds(it, EX[it.exId], loc === 'home' ? 45 : 90), 0) + t.cardioMin * 60;
  return { items, changes, dropped, estSec };
}

function exPreview(it, i, loc) {
  const ex = EX[it.exId]; const last = exposures(it.exId)[0]; const tg = targetFor(it, loc);
  const timed = ex.load === 'timed';
  return `<div class="exRow"><div class="exNum">${i + 1}</div><div class="grow">
    <div class="row between"><b>${h(ex.he)}</b><button class="why" data-act="exInfo" data-id="${ex.id}">הדגמה</button></div>
    <div class="small muted">${MUSCLES[ex.primary]} · ${it.sets} סטים × ${it.repMin}–${it.repMax}${timed ? ' שנ׳' : ' חזרות'} · מנוחה ${restText(it.rest)}${it.reducedFrom ? ` · ${it.reducedFrom}→${it.sets} סטים בגלל הזמן` : ''}</div>
    <div class="prev">${last ? `<b>בפעם הקודמת</b> (${fmtDate(last.date)}): ${last.sets.map((s) => setText(ex.id, s)).join(' · ') || '—'}` : '<b>פעם ראשונה</b> — בוחרים משקל שמשאיר 3–4 חזרות ברזרבה.'}</div>
    ${tg && tg.blocked ? '<div class="note bad small">סימנת כאב חדש בתרגיל הזה. ההמלצה עצורה — כדאי לבחור חלופה.</div>' : tg ? `<div class="target"><b>יעד היום:</b> ${targetText(ex, tg)}</div>` : ''}
  </div></div>`;
}
export function targetText(ex, tg) {
  const u = units(); const U = unitLabel(u);
  const reps = tg.reps ? tg.reps.join(', ') : '';
  if (ex.load === 'timed') return `${reps} שנ׳`;
  if (ex.load === 'bodyweight' || ex.load === 'band') return `${reps} חזרות${tg.load ? ` + ${toUnit(tg.load, u)} ${U}` : ''}`;
  if (ex.load === 'assisted') return `סיוע ${toUnit(tg.load, u)} ${U} × ${reps}`;
  return `${toUnit(tg.load, u)} ${U}${ex.load === 'perHand' ? ' לכל יד' : ''} × ${reps}`;
}

function weekStrip(d) {
  const ws = weekStart(d); const st = weekStats(ws);
  return `<div class="card"><div class="row between"><h3>השבוע</h3><span class="small muted">${st.done + st.partial} מתוך ${st.planned} אימונים${st.skipped ? ` · ${st.skipped} דולגו` : ''}</span></div>
  <div class="week">${[0, 1, 2, 3, 4, 5, 6].map((i) => { const x = addDays(ws, i); const p = plannedFor(x); const ses = sessionsOn(x).find((s) => s.status !== 'active');
    const lbl = ses ? (ses.status === 'partial' ? '◐ חלקי' : '✓ בוצע') : p ? ({ planned: 'מתוכנן', movedIn: 'הוזז לכאן', skipped: 'דולג', movedOut: 'הוזז', deloadRest: 'מנוחה' }[p.status]) : ((S.profile.restDays || []).includes(i) ? 'מנוחה קבועה' : '');
    return `<div class="d ${p && ['planned', 'movedIn'].includes(p.status) ? 't' : 'rest'} ${x === d ? 'today' : ''}"><b>${DAYS_HE[i]}</b><br>${p && ['planned', 'movedIn'].includes(p.status) ? h(p.template.name.split(' (')[0]) + '<br>' : ''}<span class="tiny">${lbl}</span></div>`; }).join('')}</div>
  ${new Date().getDay() >= 5 || weekDone(st) ? '<button class="btn sm" data-act="weekSummary" style="margin-top:8px">סיכום השבוע</button>' : ''}</div>`;
}
const weekDone = (st) => st.planned > 0 && st.done + st.partial + st.skipped >= st.planned;

// ---------- פעולות ----------
ACT.startWorkout = async (el) => {
  el.disabled = true;
  const d = today(); const p = plannedFor(d); const t = p.template; const loc = UI.todayLoc || t.loc;
  const v = todayItems(t, loc);
  await startSession({ date: d, templateId: p.templateId, items: v.items, loc, shortMinutes: UI.todayShort || null, label: UI.todayShort ? `מקוצר ל־${UI.todayShort} דק׳` : loc !== t.loc ? (loc === 'home' ? 'בבית' : 'בחדר כושר') : '', changes: v.changes });
  UI.todayShort = null; UI.todayLoc = null; UI.rerender(); window.scrollTo(0, 0);
};
ACT.trainAnyway = () => {
  const plan = planAt(today());
  sheet('איזה אימון?', Object.values(plan.templates).map((t) => `<button class="opt" data-act="anyTpl" data-id="${t.id}"><b>${h(t.name)}</b><small>כ־${templateMinutes(t)} דקות</small></button>`).join(''));
  ACT.anyTpl = async (el) => { closeSheet(); const t = plan.templates[el.dataset.id]; await startSession({ date: today(), templateId: t.id, items: t.items, loc: t.loc, label: 'אימון נוסף' }); UI.rerender(); };
};
ACT.shortOpen = () => {
  const p = plannedFor(today()); const t = p.template;
  const opts = [20, 25, 30, 35, 40, 45].filter((m) => m < templateMinutes(t));
  sheet('כמה זמן יש היום?', `<p class="muted">נבנה גרסה מקוצרת של אותו אימון ונראה מראש מה נשאר ומה יורד.</p><div class="chips">${opts.map((m) => `<button class="chip" data-act="shortPick" data-m="${m}">${m} דק׳</button>`).join('')}</div><div id="shortPrev"></div>`);
  ACT.shortPick = (el) => {
    const m = Number(el.dataset.m); const sh = shortenTemplate(t, m, S.profile, S.settings);
    document.getElementById('shortPrev').innerHTML = `<div class="card"><h3>${m} דקות · כ־${fmtMin(sh.estSec)} בפועל</h3><p><b>נשאר:</b> ${sh.items.map((i) => `${h(EX[i.exId].he)} (${i.sets} סטים${i.reducedFrom ? `, במקום ${i.reducedFrom}` : ''})`).join(', ')}</p>
      <p><b>יורד:</b> ${sh.dropped.map((i) => h(EX[i.exId].he)).join(', ') || '—'}${t.cardioMin ? `${sh.dropped.length ? ', ' : ''}אירובי ${t.cardioMin} דק׳` : ''}</p>
      <p class="small muted">התנועות המרכזיות נשארות ראשונות, ותרגילי ההשלמה מצטמצמים. ${whyBtn('short', 'למה?')}</p>
      <button class="btn pri" data-act="shortApply" data-m="${m}">לאמן כך היום</button></div>`;
  };
  ACT.shortApply = (el) => { UI.todayShort = Number(el.dataset.m); closeSheet(); UI.rerender(); };
};
ACT.shortClear = () => { UI.todayShort = null; UI.rerender(); };
ACT.locOpen = () => {
  const p = plannedFor(today()); const t = p.template;
  const profs = [['gym', 'חדר כושר'], ['home', 'בית'], ...Object.entries(S.profile.equipProfiles || {}).filter(([k]) => !['gym', 'home'].includes(k)).map(([k, v]) => [k, v.name || k])];
  sheet('איפה מתאמנים היום?', `<p class="muted">רק לאימון של היום. שאר השבוע לא משתנה.</p>${profs.map(([k, l]) => `<button class="opt ${(UI.todayLoc || t.loc) === k ? 'on' : ''}" data-act="locPick" data-k="${k}"><b>${h(l)}</b></button>`).join('')}`);
  ACT.locPick = (el) => { UI.todayLoc = el.dataset.k === t.loc ? null : el.dataset.k; closeSheet(); UI.rerender(); };
};
ACT.locClear = () => { UI.todayLoc = null; UI.rerender(); };
function moveSheet(date, title) {
  const free = freeDaysForMove(today()).filter((x) => x !== date);
  sheet(title, `${free.length ? `<p>לאן להזיז?</p>${free.map((x) => `<button class="opt" data-act="doMove" data-to="${x}"><b>${fmtDate(x)}</b></button>`).join('')}` : '<div class="note warn">אין יום פנוי השבוע בלי לשים שני אימונים באותו יום או לגעת ביום מנוחה קבוע.</div>'}
    <button class="opt" data-act="doSkip"><b>לדלג על האימון</b><small>הוא לא ייספר כאימון שבוצע</small></button>`);
  ACT.doMove = async (el) => { await moveDay(date, el.dataset.to); closeSheet(); UI.rerender(); toast(`האימון הוזז ל${fmtDate(el.dataset.to)}`); };
  ACT.doSkip = async () => { await skipDay(date); closeSheet(); UI.rerender(); toast('האימון סומן כדילוג'); };
}
ACT.missMove = (el) => moveSheet(el.dataset.date, 'להזיז את האימון שפוספס');
ACT.missSkip = async (el) => { await skipDay(el.dataset.date); UI.rerender(); toast('סומן כדילוג', { undo: () => clearOverride(el.dataset.date) }); };
ACT.moveToday = () => moveSheet(today(), 'להזיז או לדלג על האימון של היום');
ACT.undoOverride = async (el) => { await clearOverride(el.dataset.date); UI.rerender(); };
ACT.resumeSes = async (el) => { const s = S.sessions.find((x) => x.id === el.dataset.id); s.status = 'active'; await (await import('../store.js')).updateSession(s, { status: 'active' }); UI.rerender(); };
ACT.deloadOpen = () => {
  const d = today(); const ws = weekStart(d); const start = d; const end = addDays(ws, 6);
  sheet('שבוע הורדת עומס', `<p class="muted">שבוע קל כדי להתאושש. כל ההיסטוריה נשמרת, ואחריו חוזרים לאותם משקלים ולאותה התקדמות. ${whyBtn('deload', 'מה ידוע על זה?')}</p>
    ${[['volume', 'נפח מופחת', 'חצי מהסטים, אותם משקלים'], ['light', 'משקלים קלים יותר', 'אותם סטים, מאמץ נוח — 3–4 חזרות ברזרבה'], ['rest', 'שבוע מנוחה', 'בלי אימוני כוח השבוע']].map(([k, l, s]) => `<button class="opt" data-act="deloadPick" data-k="${k}"><b>${l}</b><small>${s}</small></button>`).join('')}
    <p class="small muted">התאריכים: ${fmtDate(start)} עד ${fmtDate(end)}. אימונים בשבוע הזה לא ישמשו להמלצות התקדמות.</p>`);
  ACT.deloadPick = async (el) => { await setKV('deload', { mode: el.dataset.k, start, end }); closeSheet(); UI.rerender(); toast('שבוע הורדת עומס נקבע'); };
};
ACT.deloadEnd = async () => { await setKV('deload', null); UI.rerender(); };
