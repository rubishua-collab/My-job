// מסך ״האימון שלי היום״: מה עושים היום, מה בוצע בפעם הקודמת, והתאמות למצבים שקורים בחיים.
import { S, today, plannedFor, planAt, activeSession, sessionsOn, missedThisWeek, freeDaysForMove, skipDay, moveDay, clearOverride, exposures, targetFor,
  startSession, eqFor, fatigueCheck, setKV, setsOfSession, deloadOn, weekStats, doneSessions, weekBoard, rescheduleThisWeek, rescheduleForever, lastCompleted, updateSession, restOn, changeRestEnd, endRestEarly, computeResume } from '../store.js';
import { ACT, UI, h, sheet, closeSheet, toast, whyBtn, confirmChanges, setText, restText, effortText, units } from './common.js';
import { EX, MUSCLES } from '../engine/exercises.js';
import { shortenTemplate, adaptToEquipment, templateMinutes, itemSeconds, WARMUP_SEC } from '../engine/plan.js';
import { fmtDate, addDays, weekStart, DAYS_HE, DAYS_SHORT, toUnit, unitLabel, fmtMin } from '../engine/util.js';
import { renderWorkout } from './workout.js';
import { daysBtn } from './days.js';

export function renderToday() {
  const act = activeSession();
  if (act && UI.inWorkout) return renderWorkout(act);
  const d = today(); const p = plannedFor(d); const out = [];
  const doneToday = sessionsOn(d).filter((s) => s.status !== 'active');
  out.push(`<p class="muted small" style="margin:0">${fmtDate(d)}</p>`);
  // מאיפה ממשיכים: האימון האחרון שהושלם, ומתחתיו האימון הבא (או ״המשך אימון״)
  const last = lastCompleted();
  if (last) out.push(lastCard(last));
  if (act) { out.push(continueCard(act)); out.push(weekStrip(d)); return out.join(''); }
  const rp = S.restPeriod;
  if (rp && rp.start <= d && rp.end >= d) { out.push(restCard(rp, d)); out.push(weekStrip(d)); return out.join(''); }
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

  if (!p || ['skipped', 'movedOut', 'deloadRest'].includes(p.status)) {
    const next = nextPlanned(d);
    out.push(`<div class="card"><h2>היום יום מנוחה</h2><p class="muted">${p && p.status === 'skipped' ? 'האימון של היום סומן כדילוג. ' : ''}${p && p.status === 'movedOut' ? (p.to ? `האימון של היום הוזז ל${fmtDate(p.to)}. ` : 'האימון של היום הוזז. ') : ''}${p && p.status === 'deloadRest' ? 'שבוע מנוחה. ' : ''}${next ? `האימון הבא: ${h(next.p.template.name)} ב${fmtDate(next.date)}.` : ''}</p>
      ${p && ['skipped', 'movedOut'].includes(p.status) ? `<button class="btn sm" data-act="undoOverride" data-date="${d}">ביטול ${p.status === 'skipped' ? 'הדילוג' : 'ההזזה'}</button>` : ''}
      <button class="btn" data-act="trainAnyway">להתאמן בכל זאת</button></div>`);
    out.push(weekStrip(d));
    return out.join('');
  }
  if (doneToday.length) { const nx = nextPlanned(d); if (nx) out.push(nextCard(nx)); out.push(weekStrip(d)); return out.join(''); }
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
const dayDate = (x) => `${DAYS_HE[new Date(x + 'T12:00').getDay()]} ${fmtDate(x).split(' ')[1]}`;
function restCard(rp, d) {
  const nx = nextPlanned(rp.end < d ? d : rp.end);
  const now = rp.start <= d;
  return `<div class="card" id="restCard" style="border:2px solid var(--info)"><p class="small muted" style="margin:0">${now ? 'הפסקה מאימונים' : `הפסקה מתוכננת מ${dayDate(rp.start)}`}${rp.reason ? ` · ${h(rp.reason)}` : ''}</p>
    <h2 style="margin:4px 0">במנוחה עד ${dayDate(rp.end)} כולל</h2>
    <p style="margin:0 0 10px">${nx ? `האימון הבא: <b>${h(nx.p.template.name)}</b> ביום ${dayDate(nx.date)}` : ''}</p>
    <div class="row wrap"><button class="btn sm" data-act="restEnd">שנה תאריך סיום</button><button class="btn sm" data-act="restStop">סיים מנוחה מוקדם</button></div>
    <p class="tiny muted" style="margin:8px 0 0">האימונים בטווח מסומנים ״מנוחה מתוכננת״, ורצף ההתמדה נשמר.</p></div>`;
}
ACT.restEnd = () => {
  const rp = S.restPeriod;
  sheet('שינוי תאריך סיום', `<label class="field"><span>עד איזה יום תרצה לנוח? (כולל)</span><input type="date" id="reEnd" min="${rp.start}" value="${rp.end}"></label>
    <div id="rePrev"></div><button class="btn pri big" data-act="reSave">שמור</button>`, { onMount: () => { const i = document.getElementById('reEnd'); const upd = () => { const e = i.value; if (!e || e < rp.start) return; const nx = computeResume(addDays(e, 1), rp.start); document.getElementById('rePrev').innerHTML = `<p class="small">יום המנוחה האחרון: <b>${dayDate(e)}</b><br>האימון הבא: <b>${h(nx.template.name)}</b> ביום ${dayDate(nx.date)}</p>`; }; i.addEventListener('change', upd); upd(); } });
  ACT.reSave = async (b) => { const e = document.getElementById('reEnd').value; if (!e || e < rp.start) return toast('צריך לבחור יום שלא לפני תחילת המנוחה'); b.disabled = true; await changeRestEnd(e); closeSheet(); UI.rerender(); toast(`במנוחה עד ${dayDate(e)} כולל`); };
};
ACT.restStop = () => {
  const nx = computeResume(today(), S.restPeriod.start);
  confirmChanges('לסיים את המנוחה מוקדם?', [`המנוחה מסתיימת היום`, `האימון הבא: ${nx.template.name} ביום ${dayDate(nx.date)}`], 'לסיים מנוחה', async () => { await endRestEarly(); toast('המנוחה הסתיימה'); });
};
function lastCard(s) {
  const sets = setsOfSession(s.id).filter((x) => x.type !== 'warmup');
  const exs = (s.exercises || []).filter((e) => !e.skipped).length;
  return `<div class="card" id="lastDone"><div class="row between"><span class="small muted">האימון האחרון שהושלם</span><span class="pill ${s.status === 'done' ? 'ok' : 'warn'}">${s.status === 'done' ? 'הושלם' : 'הושלם חלקית'}</span></div>
    <h2 style="margin:4px 0">${h(s.name)}</h2><p class="small muted" style="margin:0 0 8px">${fmtDate(s.date)} · ${exs} תרגילים · ${sets.length} סטים${s.endedAt ? ` · ${fmtMin((s.endedAt - s.startedAt) / 1000)} דק׳` : ''}</p>
    <div class="row wrap"><button class="btn sm" data-act="sesView" data-id="${s.id}">צפה בביצועים</button><button class="btn sm ghost" data-act="showSummary" data-id="${s.id}">מה בפעם הבאה?</button>${s.status === 'partial' && s.date === today() && !activeSession() && !restOn(today()) ? `<button class="btn sm ghost" data-act="resumeSes" data-id="${s.id}">להמשיך מאותה נקודה</button>` : ''}</div></div>`;
}
function continueCard(ses) {
  const sets = setsOfSession(ses.id); const it = ses.exercises.find((e) => e.key === ses.focus) || ses.exercises[0];
  const n = it ? sets.filter((x) => x.exKey === it.key && x.type !== 'warmup').length : 0;
  return `<div class="card" style="border:2px solid var(--acc)"><p class="small muted" style="margin:0">האימון הבא · כבר התחלת</p><h2 style="margin:2px 0">${h(ses.name)}</h2>
    <p class="small" style="margin:0 0 10px">${it ? `עצרת ב: <b>${h(EX[it.exId].he)}</b> · סט ${Math.min(n + 1, it.sets)} מתוך ${it.sets}${n >= it.sets ? ' (התרגיל הושלם)' : ''}` : ''} · ${sets.filter((x) => x.type !== 'warmup').length} סטים נשמרו</p>
    <button class="btn pri big" data-act="resumeWorkout">המשך אימון</button></div>`;
}
function nextCard(nx) {
  return `<div class="card"><p class="small muted" style="margin:0">האימון הבא בתוכנית</p><h2 style="margin:2px 0">${h(nx.p.template.name)}</h2><p class="small muted" style="margin:0 0 8px">${fmtDate(nx.date)} · כ־${templateMinutes(nx.p.template)} דקות</p><button class="btn sm" data-act="dayOpen" data-date="${nx.date}">לפרטי האימון</button></div>`;
}
ACT.resumeWorkout = () => { UI.inWorkout = true; UI.entry = null; UI.rerender(); window.scrollTo(0, 0); };
ACT.sesView = (el) => {
  const s = S.sessions.find((x) => x.id === el.dataset.id); const sets = setsOfSession(s.id);
  const body = (s.exercises || []).map((it) => { const ss = sets.filter((x) => x.exKey === it.key); const ex = EX[it.exId];
    return `<div class="exRow"><div class="grow"><b>${h(ex.he)}</b>${it.skipped ? ' <span class="pill warn">לא בוצע</span>' : ''}<div class="small">${ss.length ? ss.map((x) => (x.type === 'warmup' ? 'חימום ' : '') + setText(ex.id, x) + (x.rir != null && x.rir !== 'unsure' ? ` (${x.rir} ברזרבה)` : '')).join(' · ') : '—'}</div></div></div>`; }).join('');
  sheet(`${fmtDate(s.date)} · ${s.name}`, `<p class="muted">${s.status === 'done' ? 'הושלם' : s.status === 'partial' ? 'הושלם חלקית' : 'בתהליך'}${s.endedAt ? ` · ${fmtMin((s.endedAt - s.startedAt) / 1000)} דקות` : ''}${s.fatigue ? ` · עייפות ${s.fatigue}/5` : ''}${s.cardioDone ? ` · אירובי ${s.cardioDone} דק׳` : ''}</p><div class="card">${body}</div>`);
};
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

const shortName = (n) => n.split(' (')[0].replace('פלג גוף ', '');
export function weekStrip(d, opt = {}) {
  const ws = weekStart(d); const st = weekStats(ws); const board = weekBoard(ws);
  return `<div class="card"><div class="row between wrap"><div class="row wrap"><h3 style="margin:0">${opt.title || 'השבוע'}</h3>${daysBtn(planAt(d).trainingDays.length, 'plan')}</div><span class="small muted" id="weekCount">${st.done + st.partial} מתוך ${st.planned} אימונים${st.skipped ? ` · ${st.skipped} דולגו` : ''}</span></div>
  <div class="week" id="weekGrid">${board.map((b) => { const p = b.p; const ses = sessionsOn(b.date).find((x) => x.status !== 'active');
    const lbl = ses ? (ses.status === 'partial' ? '◐ חלקי' : '✓ בוצע') : p ? ({ planned: 'מתוכנן', movedIn: 'הוזז לכאן', skipped: 'דולג', movedOut: 'פנוי · הוזז', deloadRest: 'מנוחה', restPlanned: 'מנוחה מתוכננת' }[p.status]) : (b.rest ? 'מנוחה קבועה' : 'פנוי');
    return `<button class="d ${b.tid ? 't' : 'rest'} ${b.date === d ? 'today' : ''}" data-act="dayOpen" data-date="${b.date}" data-wd="${b.wd}" aria-label="${DAYS_HE[b.wd]}: ${b.template ? h(b.template.name) : lbl}"><b>${DAYS_SHORT[b.wd]} ${Number(b.date.slice(8))}</b>${ses ? `<span>${h(shortName(ses.name.split(' · ')[0]))}</span>` : b.template ? `<span>${h(shortName(b.template.name))}</span>` : ''}<span class="tiny">${lbl}</span></button>`; }).join('')}</div>
  ${opt.note || ''}
  <div class="row wrap" style="margin-top:8px"><button class="btn sm" data-act="schedEdit">עריכת ימי אימון</button>${new Date().getDay() >= 5 || weekDone(st) ? '<button class="btn sm" data-act="weekSummary">סיכום השבוע</button>' : ''}</div></div>`;
}
const weekDone = (st) => st.planned > 0 && st.done + st.partial + st.skipped >= st.planned;

// ---------- פעולות ----------
ACT.startWorkout = async (el) => {
  el.disabled = true;
  const d = today(); const p = plannedFor(d); const t = p.template; const loc = UI.todayLoc || t.loc;
  const v = todayItems(t, loc);
  await startSession({ date: d, templateId: p.templateId, items: v.items, loc, shortMinutes: UI.todayShort || null, label: UI.todayShort ? `מקוצר ל־${UI.todayShort} דק׳` : loc !== t.loc ? (loc === 'home' ? 'בבית' : 'בחדר כושר') : '', changes: v.changes });
  UI.todayShort = null; UI.todayLoc = null; UI.inWorkout = true; UI.rerender(); window.scrollTo(0, 0);
};
ACT.trainAnyway = () => {
  const plan = planAt(today());
  sheet('איזה אימון?', Object.values(plan.templates).map((t) => `<button class="opt" data-act="anyTpl" data-id="${t.id}"><b>${h(t.name)}</b><small>כ־${templateMinutes(t)} דקות</small></button>`).join(''));
  ACT.anyTpl = async (el) => { closeSheet(); const t = plan.templates[el.dataset.id]; await startSession({ date: today(), templateId: t.id, items: t.items, loc: t.loc, label: 'אימון נוסף' }); UI.inWorkout = true; UI.rerender(); };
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
ACT.resumeSes = async (el) => { const s = S.sessions.find((x) => x.id === el.dataset.id); await updateSession(s, { status: 'active' }); UI.inWorkout = true; UI.rerender(); };
ACT.deloadOpen = () => {
  const d = today(); const ws = weekStart(d); const start = d; const end = addDays(ws, 6);
  sheet('שבוע הורדת עומס', `<p class="muted">שבוע קל כדי להתאושש. כל ההיסטוריה נשמרת, ואחריו חוזרים לאותם משקלים ולאותה התקדמות. ${whyBtn('deload', 'מה ידוע על זה?')}</p>
    ${[['volume', 'נפח מופחת', 'חצי מהסטים, אותם משקלים'], ['light', 'משקלים קלים יותר', 'אותם סטים, מאמץ נוח — 3–4 חזרות ברזרבה'], ['rest', 'שבוע מנוחה', 'בלי אימוני כוח השבוע']].map(([k, l, s]) => `<button class="opt" data-act="deloadPick" data-k="${k}"><b>${l}</b><small>${s}</small></button>`).join('')}
    <p class="small muted">התאריכים: ${fmtDate(start)} עד ${fmtDate(end)}. אימונים בשבוע הזה לא ישמשו להמלצות התקדמות.</p>`);
  ACT.deloadPick = async (el) => { await setKV('deload', { mode: el.dataset.k, start, end }); closeSheet(); UI.rerender(); toast('שבוע הורדת עומס נקבע'); };
};
ACT.deloadEnd = async () => { await setKV('deload', null); UI.rerender(); };

// ---------- יום בלוח השבועי ----------
ACT.dayOpen = (el) => {
  const date = el.dataset.date; const b = weekBoard(weekStart(date)).find((x) => x.date === date);
  if (!b.template) {
    sheet(`${fmtDate(date)}`, `<p>${b.rest ? 'יום מנוחה קבוע.' : b.p && b.p.status === 'movedOut' ? 'האימון של היום הזה הוזז ליום אחר.' : 'אין אימון משובץ ביום הזה.'}</p>${b.past || b.rest ? '' : '<button class="btn" data-act="schedEdit">להעביר לכאן אימון</button>'}`);
    return;
  }
  const t = b.template; const loc = t.loc;
  const canStart = date === today() && !b.done && !b.active && !activeSession();
  sheet(`${fmtDate(date)} · ${t.name}`, `<p class="muted">כ־${templateMinutes(t)} דקות · ${loc === 'home' ? 'בבית' : 'בחדר כושר'}${t.cardioMin ? ` · כולל ${t.cardioMin} דק׳ אירובי` : ''}${b.p.status === 'movedIn' ? ' · הוזז ליום הזה' : ''}${b.done ? ' · בוצע ונשמר' : ''}</p>
    ${canStart ? '<button class="btn pri big" data-act="dayStart">התחל אימון</button>' : b.done ? '' : `<div class="note info small">${date < today() ? 'היום הזה כבר עבר.' : `אפשר להתחיל את האימון הזה ביום ${DAYS_HE[b.wd]}.`} ${!b.done && date !== today() && !activeSession() ? 'רוצה להתאמן בו היום? אפשר להעביר אותו להיום.' : ''}</div>${!b.done && date !== today() ? `<button class="btn" data-act="moveToTodayFrom" data-date="${date}">להעביר להיום</button>` : ''}`}
    <div class="card">${t.items.map((it, i) => exPreview(it, i, loc)).join('')}</div>
    ${b.done || b.past ? '' : `<button class="btn" data-act="schedEdit" data-from="${date}">להעביר ליום אחר</button>`}`);
  ACT.dayStart = async () => { closeSheet(); await ACT.startWorkout({ disabled: false }); };
};
ACT.moveToTodayFrom = (el) => { closeSheet(); openScheduleEditor({ from: el.dataset.date, to: today() }); };

// ---------- עריכת ימי אימון ----------
ACT.schedEdit = (el) => { closeSheet(); openScheduleEditor({ from: el && el.dataset && el.dataset.from || null }); };
export function openScheduleEditor(init = {}) {
  UI.ed = { from: null, to: null, swap: false, scope: 'week', ...init };
  if (UI.ed.to) { const tb = weekBoard().find((b) => b.date === UI.ed.to); if (tb && tb.tid) UI.ed.conflict = true; }
  sheet('עריכת ימי אימון', '<div id="edBody"></div>', { onMount: () => renderEditor() });
}
function renderEditor() {
  const el = document.getElementById('edBody'); if (!el) return;
  const e = UI.ed; const board = weekBoard(); const by = Object.fromEntries(board.map((b) => [b.date, b]));
  const dayLbl = (b) => `${DAYS_HE[b.wd]} ${fmtDate(b.date).split(' ')[1]}`;
  let html = '';
  if (!e.from) {
    const src = board.filter((b) => b.tid && !b.done && !b.active);
    html = `<p class="muted">שלב 1 מתוך 3 · איזה אימון להעביר?</p>${src.length ? src.map((b) => `<button class="opt" data-act="edFrom" data-date="${b.date}"><b>${dayLbl(b)} · ${h(b.template.name)}</b><small>כ־${templateMinutes(b.template)} דקות${b.past ? ' · היום הזה כבר עבר' : ''}</small></button>`).join('') : '<p>אין השבוע אימון שאפשר להעביר.</p>'}`;
  } else if (!e.to) {
    const f = by[e.from];
    html = `<p class="muted">שלב 2 מתוך 3 · לאיזה יום להעביר את ״${h(f.template.name)}״ (${dayLbl(f)})?</p>${board.map((b) => {
      let why = ''; if (b.date === e.from) why = 'היום הנוכחי של האימון'; else if (b.rest) why = 'יום מנוחה קבוע'; else if (b.past) why = 'היום הזה כבר עבר'; else if (b.done) why = 'בוצע בו אימון'; else if (b.active) why = 'יש בו אימון פעיל'; else if (b.skipped) why = 'סומן כדילוג';
      const st = b.tid ? `משובץ: ${h(b.template.name)}` : 'פנוי';
      return `<button class="opt" data-act="edTo" data-date="${b.date}" ${why ? 'disabled' : ''}><b>${dayLbl(b)}</b><small>${why || st}</small></button>`; }).join('')}
      <button class="btn sm ghost" data-act="edBack">→ בחירת אימון אחר</button>`;
  } else if (e.conflict && !e.swap) {
    const f = by[e.from], t = by[e.to];
    html = `<p class="muted">ב${dayLbl(t)} כבר מתוכנן אימון.</p>
      <div class="card"><b>${dayLbl(f)}:</b> ${h(f.template.name)} · כ־${templateMinutes(f.template)} דק׳<br><b>${dayLbl(t)}:</b> ${h(t.template.name)} · כ־${templateMinutes(t.template)} דק׳</div>
      <button class="opt" data-act="edSwap"><b>להחליף בין הימים</b><small>${h(f.template.name)} יעבור ל${DAYS_HE[t.wd]}, ו${h(t.template.name)} יעבור ל${DAYS_HE[f.wd]}</small></button>
      <button class="opt" data-act="edOther"><b>לבחור יום אחר</b></button>`;
  } else {
    const f = by[e.from], t = by[e.to];
    const lines = e.swap ? [`${h(f.template.name)}: ${dayLbl(f)} ← ${dayLbl(t)}`, `${h(t.template.name)}: ${dayLbl(t)} ← ${dayLbl(f)}`] : [`${h(f.template.name)}: ${dayLbl(f)} ← ${dayLbl(t)}`, `${dayLbl(f)} יתפנה`];
    html = `<p class="muted">שלב 3 מתוך 3 · אישור</p><div class="card"><ul style="margin:0;padding-inline-start:20px">${lines.map((l) => `<li>${l}</li>`).join('')}</ul>
      <p class="small muted" style="margin:6px 0 0">האימון עובר כמו שהוא: אותם תרגילים, סטים ומשקלים. מספר האימונים בשבוע לא משתנה. אימונים שכבר בוצעו נשארים בהיסטוריה.</p></div>
      <h3>לכמה זמן?</h3>
      <button class="opt ${e.scope === 'week' ? 'on' : ''}" data-act="edScope" data-v="week"><b>רק השבוע</b><small>מהשבוע הבא חוזרים לימים הקבועים</small></button>
      <button class="opt ${e.scope === 'always' ? 'on' : ''}" data-act="edScope" data-v="always"><b>מהשבוע הזה והלאה</b><small>ימי האימון הקבועים בתוכנית מתעדכנים</small></button>
      <div class="row" style="margin-top:12px"><button class="btn pri grow" data-act="edSave">שמור שינויים</button><button class="btn" data-act="edOther">בחירת יום אחר</button></div>`;
  }
  el.innerHTML = html;
}
ACT.edFrom = (b) => { UI.ed.from = b.dataset.date; renderEditor(); };
ACT.edBack = () => { UI.ed.from = null; UI.ed.to = null; renderEditor(); };
ACT.edTo = (b) => { const t = weekBoard().find((x) => x.date === b.dataset.date); UI.ed.to = t.date; UI.ed.conflict = !!t.tid; UI.ed.swap = false; renderEditor(); };
ACT.edSwap = () => { UI.ed.swap = true; renderEditor(); };
ACT.edOther = () => { UI.ed.to = null; UI.ed.swap = false; UI.ed.conflict = false; renderEditor(); };
ACT.edScope = (b) => { UI.ed.scope = b.dataset.v; renderEditor(); };
ACT.edSave = async (b) => {
  b.disabled = true; const e = UI.ed;
  if (e.scope === 'always') await rescheduleForever(e.from, e.to, e.swap); else await rescheduleThisWeek(e.from, e.to, e.swap);
  closeSheet(); UI.rerender();
  toast(e.scope === 'always' ? 'ימי האימון הקבועים עודכנו מהשבוע הזה' : 'השינוי נשמר לשבוע הזה');
};
