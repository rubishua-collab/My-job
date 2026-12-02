// מסך אימון פעיל: הזנה ביד אחת, שמירה מיידית של כל סט, טיימר מנוחה לפי שעון אמיתי, החלפת מכשיר והמלצה לפעם הבאה.
import { S, today, setsOfSession, addSet, updateSet, deleteSet, undo, canUndo, updateSession, finishSession, exposures, targetFor, recommendationFor,
  eqFor, progCtx, setKV, pushUndo, planAt } from '../store.js';
import { ACT, UI, h, sheet, closeSheet, toast, whyBtn, setText, loadHint, restText, effortText, showRIRTerm, units } from './common.js';
import { EX, MUSCLES } from '../engine/exercises.js';
import { swapCandidates } from '../engine/plan.js';
import { fmtClock, fmtDate, toUnit, fromUnit, unitLabel, LB } from '../engine/util.js';
import { targetText } from './today.js';
import { showExercise } from './library.js';

// ---------- טיימר (נשמר מקומית, מחושב לפי שעת סיום — נכון גם אחרי נעילת מסך) ----------
const TKEY = 'apexTimer';
export function getTimer() { try { return JSON.parse(localStorage.getItem(TKEY) || 'null'); } catch { return UI.timer || null; } }
function setTimer(t) { UI.timer = t; try { t ? localStorage.setItem(TKEY, JSON.stringify(t)) : localStorage.removeItem(TKEY); } catch { /* מצב פרטי */ } notifySW(t); }
function notifySW(t) { try { if (navigator.serviceWorker && navigator.serviceWorker.controller && 'Notification' in window && Notification.permission === 'granted') navigator.serviceWorker.controller.postMessage({ type: 'rest', endAt: t && !t.alerted ? t.endAt : null, body: t && t.label }); } catch { /* לא נתמך */ } }
export function startTimer(sec, kind, label) { setTimer({ endAt: Date.now() + sec * 1000, total: sec, kind, label, alerted: false }); }
let audio = null;
function unlockAudio() { try { audio = audio || new (window.AudioContext || window.webkitAudioContext)(); if (audio.state === 'suspended') audio.resume(); } catch { /* אין קול */ } }
function alertDone() {
  if (S.settings.timerVibrate && navigator.vibrate) navigator.vibrate([300, 150, 300]);
  if (S.settings.timerSound && audio) { const o = audio.createOscillator(); const g = audio.createGain(); o.frequency.value = 880; o.connect(g); g.connect(audio.destination); g.gain.setValueAtTime(0.25, audio.currentTime); g.gain.exponentialRampToValueAtTime(0.001, audio.currentTime + 0.6); o.start(); o.stop(audio.currentTime + 0.6); }
}
setInterval(() => {
  const t = getTimer(); const el = document.getElementById('clock');
  const ses = document.getElementById('elapsed');
  if (ses && UI.activeStart) ses.textContent = fmtClock((Date.now() - UI.activeStart) / 1000);
  if (!t || !el) return;
  const left = (t.endAt - Date.now()) / 1000;
  el.textContent = left > 0 ? fmtClock(left) : '+' + fmtClock(-left);
  const box = document.getElementById('timerBox');
  if (left <= 0 && !t.alerted) { t.alerted = true; setTimer(t); alertDone(); }
  if (box) { box.classList.toggle('done', left <= 0); const lbl = document.getElementById('timerLbl'); if (lbl && left <= 0) lbl.textContent = t.kind === 'trans' ? 'אפשר להתחיל את התרגיל הבא' : 'המנוחה הסתיימה — לסט הבא'; }
}, 250);
document.addEventListener('visibilitychange', () => { if (!document.hidden) { const t = getTimer(); if (t && Date.now() > t.endAt && !t.alerted) { t.alerted = true; setTimer(t); alertDone(); } } });

// ---------- ערכי ברירת מחדל להזנה ----------
function dbList(ses) {
  const ctx = progCtx(null, ses.loc);
  if (units() === 'lb' && ses.loc === 'gym') return Array.from({ length: 30 }, (_, i) => (i + 1) * 5 * LB);
  return ctx.dbWeights;
}
function stepFor(ex, ses) {
  const inc = S.settings.increments; const lb = units() === 'lb';
  return { barbell: lb ? 5 * LB : inc.barbell, machine: lb ? 10 * LB : inc.machine, cable: lb ? 5 * LB : inc.cable, assisted: lb ? 10 * LB : inc.assisted, bodyweight: lb ? 5 * LB : 2.5, timed: lb ? 5 * LB : 2.5 }[ex.load] || 2.5;
}
function prefill(ses, it) {
  const kept = storedEntry(ses, it); if (kept) { const { sid, ...e } = kept; void sid; return e; }
  const ex = EX[it.exId]; const logged = setsOfSession(ses.id).filter((s) => s.exKey === it.key && s.exId === it.exId);
  const lastLogged = logged[logged.length - 1];
  const e = { exKey: it.key, exId: it.exId, type: 'work', weight: null, reps: it.repMin, seconds: it.repMin, assist: null, added: 0, band: '' };
  if (lastLogged) return { ...e, weight: lastLogged.weight, reps: lastLogged.reps, seconds: lastLogged.seconds, assist: lastLogged.assist, added: lastLogged.added || 0, band: lastLogged.band || '' };
  const tg = targetFor(it, ses.loc, ses.id);
  if (tg && !tg.blocked && tg.load != null) {
    const k = ex.load === 'assisted' ? 'assist' : ['bodyweight', 'timed'].includes(ex.load) ? 'added' : 'weight';
    e[k] = tg.load; if (tg.reps) { if (ex.load === 'timed') e.seconds = tg.reps[0]; else e.reps = tg.reps[0]; }
    return e;
  }
  const last = exposures(it.exId, ses.id)[0];
  if (last && last.sets[0]) { const s = last.sets[0]; return { ...e, weight: s.weight, reps: s.reps, seconds: s.seconds, assist: s.assist, added: s.added || 0 }; }
  return e;
}

// ---------- תצוגה ----------
export function renderWorkout(ses) {
  UI.activeStart = ses.startedAt;
  const sets = setsOfSession(ses.id);
  if (!ses.exercises.some((e) => e.key === ses.focus)) ses.focus = ses.exercises[0] && ses.exercises[0].key;
  const focus = ses.exercises.find((e) => e.key === ses.focus);
  if (!UI.entry || UI.entry.exKey !== ses.focus || UI.entry.exId !== (focus && focus.exId)) UI.entry = focus ? prefill(ses, focus) : null;
  const t = getTimer();
  const workDone = (it) => sets.filter((s) => s.exKey === it.key && s.type !== 'warmup').length;
  return `<div class="wkHead"><div class="row"><div class="grow"><b>${h(ses.name)}</b><div class="small muted">⏱ <span id="elapsed">${fmtClock((Date.now() - ses.startedAt) / 1000)}</span> · ${ses.exercises.filter((it) => workDone(it) >= it.sets).length}/${ses.exercises.length} תרגילים</div></div>
    <button class="btn sm ghost" data-act="leaveWorkout" aria-label="למסך הבית, האימון נשמר">בית</button>
    <button class="btn sm" data-act="undo" ${canUndo() ? '' : 'disabled'} aria-label="ביטול הפעולה האחרונה">↶ בטל</button>
    <button class="btn sm pri" data-act="finishOpen">סיום</button></div>
    ${t ? `<div class="timer ${t.kind === 'trans' ? 'trans' : ''}" id="timerBox"><div class="grow"><div class="small" id="timerLbl">${t.kind === 'trans' ? 'מעבר לתרגיל הבא' : 'מנוחה'}${t.label ? ' · ' + h(t.label) : ''}</div><div class="clock" id="clock">${fmtClock(Math.max(0, (t.endAt - Date.now()) / 1000))}</div></div>
      <button class="btn sm" data-act="timerAdd">+30 שנ׳</button><button class="btn sm" data-act="timerStop">סגור</button></div>` : ''}
  </div>
  ${ses.changes && ses.changes.length ? '<p class="small muted">אימון בציוד אחר להיום — התוכנית השבועית לא השתנתה.</p>' : ''}
  ${ses.exercises.map((it, i) => exCard(ses, it, i, sets)).join('')}
  ${ses.cardioMin ? `<div class="card"><b>אירובי ${ses.cardioMin} דקות</b><div class="small muted">בסוף האימון. נרשום כמה בוצע בסיום.</div></div>` : ''}
  <button class="btn" data-act="addExercise" style="width:100%;margin:8px 0">+ הוספת תרגיל להיום</button>
  ${focus ? logger(ses, focus) : ''}`;
}

function exCard(ses, it, i, allSets) {
  const ex = EX[it.exId]; const sets = allSets.filter((s) => s.exKey === it.key);
  const work = sets.filter((s) => s.type !== 'warmup').length; const isF = ses.focus === it.key;
  const last = exposures(it.exId, ses.id)[0]; const tg = targetFor(it, ses.loc, ses.id);
  const timed = ex.load === 'timed';
  const head = `<button class="hd" data-act="focusEx" data-key="${it.key}" aria-expanded="${isF}"><div class="exNum">${work >= it.sets ? '✓' : i + 1}</div><div class="grow"><b>${h(ex.he)}</b><div class="small muted">${MUSCLES[ex.primary]} · ${work}/${it.sets} סטים${it.swappedFrom ? ' · הוחלף להיום' : ''}</div></div><span aria-hidden="true">${isF ? '▾' : '◂'}</span></button>`;
  if (!isF) return `<div class="exCard ${work >= it.sets ? 'doneEx' : ''}">${head}</div>`;
  return `<div class="exCard focus">${head}<div class="bd">
    <div class="small"><b>היעד היום:</b> ${it.sets} סטים × ${it.repMin}–${it.repMax} ${timed ? 'שניות' : 'חזרות'} · מנוחה <button class="why" data-act="restEdit" data-key="${it.key}">${restText(it.rest)} ✎</button></div>
    <div class="small muted">${effortText(it)}</div>
    ${tg && tg.blocked ? '<div class="note bad small">סימנת כאב חדש בתרגיל הזה באימון קודם. ההמלצה לעלות עומס עצורה. אם עדיין כואב — עדיף להחליף תרגיל.</div>' : tg ? `<div class="target"><b>יעד לפי ההמלצה:</b> ${targetText(ex, tg)}</div>` : ''}
    <div class="prev">${last ? `<b>בפעם הקודמת</b> (${fmtDate(last.date)}): ${last.all.map((s) => (s.type === 'warmup' ? 'חימום ' : '') + setText(ex.id, s)).join(' · ')}` : '<b>פעם ראשונה בתרגיל.</b> בחרו משקל שמשאיר 3–4 חזרות ברזרבה; אם קל מדי — מעלים בסט הבא.'}</div>
    <div class="setList">${sets.length ? sets.map((s, n) => setRow(s, n, sets)).join('') : '<p class="small muted">עוד לא נשמרו סטים בתרגיל הזה.</p>'}</div>
    ${UI.rirFor && sets.some((s) => s.id === UI.rirFor) ? rirBox(sets.find((s) => s.id === UI.rirFor)) : ''}
    <div class="row wrap">
      <button class="btn sm" data-act="exInfo" data-id="${ex.id}">הדגמה ודגשים</button>
      <button class="btn sm" data-act="swapOpen" data-key="${it.key}">המכשיר תפוס — מצא לי חלופה</button>
      <button class="btn sm" data-act="plannedSets" data-key="${it.key}" data-d="1" aria-label="הוספת סט מתוכנן">+ סט</button>
      <button class="btn sm" data-act="plannedSets" data-key="${it.key}" data-d="-1" aria-label="הורדת סט מתוכנן" ${it.sets <= 1 ? 'disabled' : ''}>− סט</button>
      <button class="btn sm ghost" data-act="nextEx">לתרגיל הבא ←</button>
    </div></div></div>`;
}
function setRow(s, n, sets) {
  const workIdx = sets.filter((x) => x.type !== 'warmup').indexOf(s);
  const flags = [s.fail ? 'כשל' : '', s.techBreak ? 'טכניקה' : '', s.pain ? 'כאב' : ''].filter(Boolean);
  const rir = s.rir == null ? '' : s.rir === 'unsure' ? 'לא בטוח' : `${s.rir}${s.rir >= 5 ? '+' : ''} ברזרבה`;
  return `<div class="setRow ${s.type === 'warmup' ? 'wu' : ''}"><span class="n">${s.type === 'warmup' ? 'ח' : workIdx + 1}</span><span class="v">${setText(s.exId, s)}</span>
    <span class="tiny muted">${s.type === 'warmup' ? 'חימום' : rir}${flags.length ? ` <span class="pill bad">${flags.join(', ')}</span>` : ''}</span>
    ${s.type !== 'warmup' && s.rir == null ? `<button class="btn sm ghost" data-act="rirOpen" data-id="${s.id}" aria-label="דירוג מאמץ">מאמץ</button>` : ''}
    <button class="btn sm ghost" data-act="setEdit" data-id="${s.id}" aria-label="תיקון סט">✎</button></div>`;
}
function rirBox(s) {
  const adv = showRIRTerm();
  return `<div class="rirBox"><b>כמה חזרות טובות נוספות הרגשת שיכולת לבצע?</b>${adv ? ' <span class="small muted">(RIR)</span>' : ''}
    <div class="chips" style="margin:8px 0">${[0, 1, 2, 3, 4, 5].map((n) => `<button class="chip ${s.rir === n ? 'on' : ''}" data-act="rirSet" data-id="${s.id}" data-v="${n}">${n === 5 ? '5+' : n}</button>`).join('')}<button class="chip ${s.rir === 'unsure' ? 'on' : ''}" data-act="rirSet" data-id="${s.id}" data-v="unsure">לא בטוח</button></div>
    <div class="chips">${[['fail', 'לא הצלחתי להשלים חזרה (כשל)'], ['techBreak', 'הטכניקה התפרקה'], ['pain', 'כאב חדש']].map(([k, l]) => `<button class="chip ${s[k] ? 'on' : ''}" data-act="flagSet" data-id="${s.id}" data-k="${k}">${l}</button>`).join('')}</div>
    <p class="tiny muted">זו הערכה אישית — נשקלל אותה יחד עם החזרות, הטכניקה והמגמה. ${whyBtn('effort', 'למה שואלים?')}</p>
    <button class="btn sm" data-act="rirClose">סגור</button></div>`;
}

function logger(ses, it) {
  const ex = EX[it.exId]; const e = UI.entry; const u = units(); const U = unitLabel(u);
  const field = ex.load === 'assisted' ? 'assist' : ['bodyweight', 'timed'].includes(ex.load) ? 'added' : ex.load === 'band' ? null : 'weight';
  const val = field ? (e[field] == null ? '' : toUnit(e[field], u)) : '';
  const repField = ex.load === 'timed' ? 'seconds' : 'reps';
  const logged = setsOfSession(ses.id).filter((s) => s.exKey === it.key && s.type !== 'warmup').length;
  return `<div class="logger" role="region" aria-label="הזנת סט"><div class="in">
    <div class="row between small"><b>${h(ex.he)}</b><span class="muted">סט ${e.type === 'warmup' ? 'חימום' : (logged + 1) + ' מתוך ' + it.sets}</span></div>
    <div class="split2" style="margin-top:4px">
      ${field ? `<div><div class="stepLbl">${field === 'added' ? `משקל נוסף (${U}, לא חובה)` : loadHint(ex.id)}</div><div class="stepper"><button data-act="stepW" data-d="-1" aria-label="פחות משקל">−</button><input id="inW" inputmode="decimal" type="number" step="any" value="${val}" placeholder="${field === 'added' ? '0' : 'משקל'}" aria-label="${field === 'assist' ? 'כמות סיוע' : 'משקל'}" data-chg="inW"><button data-act="stepW" data-d="1" aria-label="יותר משקל">+</button></div></div>`
        : `<div><div class="stepLbl">גומייה</div><select data-chg="inBand" aria-label="עוצמת גומייה" style="min-height:56px">${['', 'קלה', 'בינונית', 'חזקה', 'חזקה מאוד'].map((b) => `<option ${e.band === b ? 'selected' : ''}>${b}</option>`).join('')}</select></div>`}
      <div><div class="stepLbl">${repField === 'seconds' ? 'שניות' : 'חזרות'}</div><div class="stepper"><button data-act="stepR" data-d="-1" aria-label="פחות">−</button><input id="inR" inputmode="numeric" type="number" value="${e[repField] ?? ''}" aria-label="${repField === 'seconds' ? 'שניות' : 'חזרות'}" data-chg="inR"><button data-act="stepR" data-d="1" aria-label="יותר">+</button></div></div>
    </div>
    <div class="row" style="margin-top:8px">
      <button class="btn sm ${e.type === 'warmup' ? 'on' : ''}" data-act="toggleWarm" aria-pressed="${e.type === 'warmup'}">חימום</button>
      <button class="btn sm" data-act="copyPrev" ${setsOfSession(ses.id).some((s) => s.exKey === it.key) ? '' : 'disabled'}>העתק סט קודם</button>
      <button class="btn pri grow" data-act="saveSet" style="min-height:56px;font-size:1.1rem">✓ שמור סט</button>
    </div></div></div>`;
}

// ---------- פעולות ----------
const cur = () => S.sessions.find((s) => s.status === 'active');
const readInputs = () => {
  const ses = cur(); const it = ses.exercises.find((e) => e.key === ses.focus); const ex = EX[it.exId]; const e = UI.entry;
  const w = document.getElementById('inW'); const r = document.getElementById('inR');
  const field = ex.load === 'assisted' ? 'assist' : ['bodyweight', 'timed'].includes(ex.load) ? 'added' : ex.load === 'band' ? null : 'weight';
  if (w && field) e[field] = w.value === '' ? null : fromUnit(w.value, units());
  if (r) e[ex.load === 'timed' ? 'seconds' : 'reps'] = r.value === '' ? null : Math.max(0, Math.round(Number(r.value)));
  saveEntry(ses);
  return { ses, it, ex, e, field };
};
// ערכים שהוקלדו ועוד לא נשמרו כסט — נשמרים מקומית, כדי לשרוד פתיחת צ׳אט, מעבר מסך או רענון
function saveEntry(ses) { try { localStorage.setItem('apexEntry', JSON.stringify({ sid: ses.id, ...UI.entry })); } catch { /* מצב פרטי */ } }
function storedEntry(ses, it) { try { const e = JSON.parse(localStorage.getItem('apexEntry') || 'null'); return e && e.sid === ses.id && e.exKey === it.key && e.exId === it.exId ? e : null; } catch { return null; } }
ACT.inW = () => readInputs();
ACT.inR = () => readInputs();
ACT.inBand = (el) => { UI.entry.band = el.value; };
ACT.focusEx = async (el) => { const ses = cur(); await updateSession(ses, { focus: el.dataset.key }); UI.rirFor = null; UI.rerender(); };
ACT.nextEx = async () => { const ses = cur(); const i = ses.exercises.findIndex((e) => e.key === ses.focus); const n = ses.exercises[i + 1]; if (n) { await updateSession(ses, { focus: n.key }); UI.rerender(); window.scrollTo(0, 0); } };
ACT.stepW = (el) => {
  const { ses, ex, e, field } = readInputs(); const d = Number(el.dataset.d);
  if (['perHand', 'singleDB'].includes(ex.load)) {
    const list = dbList(ses); const v = e.weight ?? 0;
    const next = d > 0 ? list.find((w) => w > v + 0.01) : [...list].reverse().find((w) => w < v - 0.01);
    e.weight = next ?? (d > 0 ? v + (units() === 'lb' ? 5 * LB : 1) : Math.max(0, v - 1));
  } else { const st = stepFor(ex, ses); e[field] = Math.max(0, Math.round(((e[field] || 0) + d * st) * 100) / 100); }
  UI.rerender();
};
ACT.stepR = (el) => { const { ex, e } = readInputs(); const k = ex.load === 'timed' ? 'seconds' : 'reps'; e[k] = Math.max(0, (e[k] || 0) + Number(el.dataset.d) * (k === 'seconds' ? 5 : 1)); UI.rerender(); };
ACT.toggleWarm = () => { readInputs(); UI.entry.type = UI.entry.type === 'warmup' ? 'work' : 'warmup'; UI.rerender(); };
ACT.copyPrev = () => { const ses = cur(); const prev = setsOfSession(ses.id).filter((s) => s.exKey === ses.focus).pop(); if (!prev) return; Object.assign(UI.entry, { weight: prev.weight, reps: prev.reps, seconds: prev.seconds, assist: prev.assist, added: prev.added, band: prev.band, type: prev.type }); UI.rerender(); };
ACT.saveSet = async (el) => {
  unlockAudio();
  const { ses, it, ex, e, field } = readInputs();
  const repK = ex.load === 'timed' ? 'seconds' : 'reps';
  if (!e[repK]) { toast(ex.load === 'timed' ? 'כמה שניות?' : 'כמה חזרות?'); return; }
  if (field === 'weight' && e.weight == null) { toast('מה המשקל? אפשר להזין 0 אם אין'); return; }
  el.disabled = true;
  const data = { type: e.type, weight: field === 'weight' ? e.weight : null, assist: field === 'assist' ? e.assist ?? 0 : null, added: field === 'added' ? e.added || 0 : null, band: e.band || null, reps: repK === 'reps' ? e.reps : null, seconds: repK === 'seconds' ? e.seconds : null };
  const s = await addSet(ses, it.key, data);
  try { localStorage.removeItem('apexEntry'); } catch { /* */ }
  if (!s) { el.disabled = false; return; }
  const work = setsOfSession(ses.id).filter((x) => x.exKey === it.key && x.type !== 'warmup').length;
  if (s.type === 'warmup') { UI.entry.type = work ? 'work' : 'warmup'; }
  else {
    UI.rirFor = s.id;
    const nextIt = ses.exercises[ses.exercises.findIndex((x) => x.key === it.key) + 1];
    if (work >= it.sets) startTimer(S.settings.transitionSec, 'trans', nextIt ? EX[nextIt.exId].he : 'סיום');
    else startTimer(it.rest, 'rest', `${ex.he} · סט ${work + 1}`);
  }
  if (navigator.vibrate) navigator.vibrate(30);
  toast(`נשמר: ${setText(ex.id, s)}`, { undo: async () => { await undo(); UI.rirFor = null; } });
  UI.rerender();
};
ACT.leaveWorkout = () => { readInputs(); UI.inWorkout = false; UI.rerender(); window.scrollTo(0, 0); };
ACT.undo = async () => { const m = await undo(); UI.rirFor = null; UI.entry = null; if (m) toast(m); UI.rerender(); };
ACT.timerAdd = () => { const t = getTimer(); if (!t) return; t.endAt = Math.max(t.endAt, Date.now()) + 30000; t.alerted = false; setTimer(t); UI.rerender(); };
ACT.timerStop = () => { setTimer(null); UI.rerender(); };
ACT.rirOpen = (el) => { UI.rirFor = el.dataset.id; UI.rerender(); };
ACT.rirClose = () => { UI.rirFor = null; UI.rerender(); };
ACT.rirSet = async (el) => { const s = S.sets.find((x) => x.id === el.dataset.id); const v = el.dataset.v === 'unsure' ? 'unsure' : Number(el.dataset.v); await updateSet(s, { rir: s.rir === v ? null : v }, false); UI.rerender(); };
ACT.flagSet = async (el) => {
  const s = S.sets.find((x) => x.id === el.dataset.id); const k = el.dataset.k;
  await updateSet(s, { [k]: !s[k] }); UI.rerender();
  if (k === 'pain' && s.pain) painSheet(s);
};
function painSheet(s) {
  sheet('כאב חדש', `<div class="note bad">כדאי לעצור את התרגיל הזה להיום. לא ממשיכים דרך כאב.</div>
    <p>אם הכאב חד, מחמיר, נמשך יותר מכמה ימים, או מלווה בנפיחות, חוסר תחושה או חולשה — כדאי לפנות לרופא או לפיזיותרפיסט.</p>
    <p class="small muted">ההמלצה להעלות עומס בתרגיל הזה נעצרת עד שיסומן שהכאב חלף. ${whyBtn('pain', 'למה?')}</p>
    <button class="opt" data-act="painSwap" data-key="${s.exKey}"><b>להחליף לתרגיל חלופי</b><small>תרגיל אחר לאותה מטרה, לפי הציוד והמגבלות</small></button>
    <button class="opt" data-act="painSkip"><b>לעבור לתרגיל הבא</b></button>
    <button class="opt" data-act="closeSheet"><b>הכאב היה רגעי וחלף — להמשיך בזהירות</b></button>`);
  ACT.painSwap = (el) => { closeSheet(); swapOpen(el.dataset.key); };
  ACT.painSkip = async () => { closeSheet(); await ACT.nextEx(); };
}
ACT.setEdit = (el) => {
  const s = S.sets.find((x) => x.id === el.dataset.id); const ex = EX[s.exId]; const u = units();
  const fld = ex.load === 'assisted' ? 'assist' : ['bodyweight', 'timed'].includes(ex.load) ? 'added' : ex.load === 'band' ? null : 'weight';
  sheet('תיקון סט', `${fld ? `<label class="field"><span>${loadHint(ex.id)}</span><input type="number" step="any" inputmode="decimal" id="edW" value="${toUnit(s[fld], u)}"></label>` : ''}
    <label class="field"><span>${ex.load === 'timed' ? 'שניות' : 'חזרות'}</span><input type="number" inputmode="numeric" id="edR" value="${ex.load === 'timed' ? s.seconds : s.reps}"></label>
    <div class="chips"><button class="chip ${s.type === 'warmup' ? 'on' : ''}" data-act="edType" data-v="warmup">סט חימום</button><button class="chip ${s.type !== 'warmup' ? 'on' : ''}" data-act="edType" data-v="work">סט עבודה</button></div>
    <div class="row" style="margin-top:14px"><button class="btn pri grow" data-act="edSave">שמירת התיקון</button><button class="btn danger" data-act="edDel">מחיקת הסט</button></div>`);
  let type = s.type;
  ACT.edType = (b) => { type = b.dataset.v; b.parentElement.querySelectorAll('.chip').forEach((c) => c.classList.toggle('on', c === b)); };
  ACT.edSave = async () => {
    const patch = { type };
    const w = document.getElementById('edW'); const r = document.getElementById('edR');
    if (w && fld) patch[fld] = w.value === '' ? null : fromUnit(w.value, u);
    patch[ex.load === 'timed' ? 'seconds' : 'reps'] = Number(r.value) || 0;
    await updateSet(s, patch); closeSheet(); UI.entry = null; UI.rerender(); toast('הסט תוקן', { undo: () => undo() });
  };
  ACT.edDel = async () => { await deleteSet(s); closeSheet(); UI.entry = null; UI.rerender(); toast('הסט נמחק', { undo: () => undo() }); };
};
ACT.plannedSets = async (el) => { const ses = cur(); const it = ses.exercises.find((e) => e.key === el.dataset.key); it.sets = Math.max(1, it.sets + Number(el.dataset.d)); await updateSession(ses, { exercises: ses.exercises }); UI.rerender(); };
ACT.restEdit = (el) => {
  const ses = cur(); const it = ses.exercises.find((e) => e.key === el.dataset.key);
  const body = () => `<p class="muted">נקודת פתיחה: 2.5–3 דקות בתרגיל מורכב, 90–120 שניות בתרגיל בידוד. אפשר לשנות לפי התחושה. ${whyBtn('rest', 'למה?')}</p>
    <div class="row" style="justify-content:center"><button class="btn" data-act="rest±" data-d="-15">−15</button><b style="font-size:1.6rem;min-width:5ch;text-align:center" id="restV">${fmtClock(it.rest)}</b><button class="btn" data-act="rest±" data-d="15">+15</button></div>
    <div class="row" style="margin-top:12px"><button class="btn grow" data-act="restSave" data-all="0">רק באימון הזה</button><button class="btn pri grow" data-act="restSave" data-all="1">תמיד בתרגיל הזה</button></div>`;
  sheet('זמן מנוחה', body());
  ACT['rest±'] = (b) => { it.rest = Math.max(15, it.rest + Number(b.dataset.d)); document.getElementById('restV').textContent = fmtClock(it.rest); };
  ACT.restSave = async (b) => { await updateSession(ses, { exercises: ses.exercises }); if (b.dataset.all === '1') await setKV('settings', { ...S.settings, restOverride: { ...S.settings.restOverride, [it.exId]: it.rest } }); closeSheet(); UI.rerender(); };
};
ACT.exInfo = (el) => showExercise(el.dataset.id);

// ״המכשיר תפוס — מצא לי חלופה״
function swapOpen(key) {
  const ses = cur(); const it = ses.exercises.find((e) => e.key === key);
  const cands = swapCandidates(it, S.profile, eqFor(ses.loc), ses.exercises.map((e) => e.exId)).slice(0, 6);
  sheet('חלופה ל' + EX[it.exId].he, cands.length ? `<p class="muted">תרגילים לאותה מטרה, עם הציוד הזמין ובלי להתנגש במגבלות שסימנת.</p>${cands.map((ex) => {
    const last = exposures(ex.id)[0];
    return `<button class="opt" data-act="swapPick" data-id="${ex.id}"><b>${h(ex.he)}</b><small>${MUSCLES[ex.primary]} · ${last ? `ביצוע אחרון (${fmtDate(last.date)}): ${last.sets.map((s) => setText(ex.id, s)).join(' · ')}` : 'אין עדיין היסטוריה בתרגיל הזה'}</small></button>`; }).join('')}` : '<div class="note warn">לא נמצאה חלופה מתאימה עם הציוד הזה.</div>');
  ACT.swapPick = (el) => {
    const id = el.dataset.id;
    sheet('להחליף רק להיום?', `<button class="opt" data-act="swapDo" data-scope="today"><b>רק להיום</b><small>התוכנית נשארת כמו שהיא</small></button>
      <button class="opt" data-act="swapDo" data-scope="plan"><b>להחליף בתוכנית</b><small>${h(EX[id].he)} יחליף את ${h(EX[it.exId].he)} גם באימונים הבאים</small></button>`);
    ACT.swapDo = async (b) => {
      const before = structuredClone(ses.exercises);
      const tg = targetFor({ ...it, exId: id }, ses.loc, ses.id);
      Object.assign(it, { swappedFrom: it.swappedFrom || it.exId, exId: id });
      if (b.dataset.scope === 'plan') {
        const tid = ses.templateId; const ov = structuredClone(S.overrides); ov[tid] = { ...(ov[tid] || {}), [it.key]: id };
        await setKV('overrides', ov); delete it.swappedFrom;
      }
      await updateSession(ses, { exercises: ses.exercises });
      pushUndo({ type: 'swap', ses, before });
      UI.entry = null; closeAllSheets(); UI.rerender();
      toast(b.dataset.scope === 'plan' ? 'הוחלף בתוכנית' : 'הוחלף להיום', { undo: () => undo() });
      void tg;
    };
  };
}
ACT.swapOpen = (el) => swapOpen(el.dataset.key);
function closeAllSheets() { document.querySelectorAll('.sheetBg').forEach(() => closeSheet()); }
ACT.addExercise = () => {
  const ses = cur();
  const groups = ['hpush', 'hpull', 'vpush', 'vpull', 'squat', 'hinge', 'lunge', 'lateral', 'biceps', 'triceps', 'calf', 'core'];
  const list = []; const seen = new Set(ses.exercises.map((e) => e.exId));
  for (const r of groups) for (const ex of swapCandidates({ role: r, exId: '__', main: false }, S.profile, eqFor(ses.loc), [...seen]).slice(0, 2)) if (!seen.has(ex.id)) { seen.add(ex.id); list.push([r, ex]); }
  sheet('הוספת תרגיל להיום', list.map(([r, ex]) => `<button class="opt" data-act="addExPick" data-id="${ex.id}" data-r="${r}"><b>${h(ex.he)}</b><small>${MUSCLES[ex.primary]}</small></button>`).join(''));
  ACT.addExPick = async (el) => {
    const ex = EX[el.dataset.id];
    const it = { key: `extra:${el.dataset.r}:${Date.now()}`, role: el.dataset.r, main: false, exId: ex.id, sets: 2, repMin: ex.kind === 'compound' ? 8 : 10, repMax: ex.kind === 'compound' ? 12 : 15, rest: ex.kind === 'compound' ? S.settings.rest.compound : S.settings.rest.isolation, rirLo: 1, rirHi: 3, warmupSets: 0 };
    ses.exercises.push(it); await updateSession(ses, { exercises: ses.exercises, focus: it.key }); closeSheet(); UI.rerender();
  };
};

// ---------- סיום ----------
ACT.finishOpen = () => {
  const ses = cur(); const sets = setsOfSession(ses.id);
  const per = ses.exercises.map((it) => ({ it, n: sets.filter((s) => s.exKey === it.key && s.type !== 'warmup').length }));
  const none = per.filter((x) => x.n === 0); const short = per.filter((x) => x.n > 0 && x.n < x.it.sets);
  const complete = !none.length && !short.length;
  let fatigue = null; let cardio = ses.cardioMin || 0;
  sheet('סיום האימון', `<p>${per.reduce((a, x) => a + x.n, 0)} סטי עבודה נשמרו.</p>
    ${none.length ? `<div class="note warn">לא בוצעו: ${none.map((x) => h(EX[x.it.exId].he)).join(', ')}. הם לא ייספרו כתרגילים שבוצעו.</div>` : ''}
    ${short.length ? `<div class="note info">בוצעו חלקית: ${short.map((x) => `${h(EX[x.it.exId].he)} (${x.n}/${x.it.sets})`).join(', ')}</div>` : ''}
    ${ses.cardioMin ? `<h3>כמה דקות אירובי בוצעו?</h3><div class="row"><button class="btn" data-act="cardio±" data-d="-5">−5</button><b id="cardV" style="min-width:5ch;text-align:center">${cardio}</b><button class="btn" data-act="cardio±" data-d="5">+5</button></div>` : ''}
    <h3>איך העייפות הכללית עכשיו?</h3><div class="chips">${[1, 2, 3, 4, 5].map((n) => `<button class="chip" data-act="fat" data-v="${n}">${n}${n === 1 ? ' · רענן/ה' : n === 5 ? ' · מותש/ת' : ''}</button>`).join('')}</div>
    <div style="margin-top:14px">${complete ? '<button class="btn pri big" data-act="finDo" data-st="done">סיום אימון</button>' : '<button class="btn pri big" data-act="finDo" data-st="partial">לסגור כאימון חלקי</button><button class="btn big" style="margin-top:8px" data-act="closeSheet">להמשיך מאותה נקודה</button>'}</div>`);
  ACT['cardio±'] = (b) => { cardio = Math.max(0, cardio + Number(b.dataset.d)); document.getElementById('cardV').textContent = cardio; };
  ACT.fat = (b) => { fatigue = Number(b.dataset.v); b.parentElement.querySelectorAll('.chip').forEach((c) => c.classList.toggle('on', c === b)); };
  ACT.finDo = async (b) => {
    b.disabled = true;
    await finishSession(ses, { status: b.dataset.st, fatigue });
    if (ses.cardioMin) await updateSession(ses, { cardioDone: cardio });
    setTimer(null); UI.entry = null; UI.rirFor = null; UI.inWorkout = false; closeSheet(); UI.rerender(); window.scrollTo(0, 0);
    showSummary(ses.id);
  };
};

// ״מה כדאי לעשות בפעם הבאה״ — המלצה לכל תרגיל שבוצע, עם אישור, עריכה או דחייה
export function showSummary(sid) {
  const ses = S.sessions.find((s) => s.id === sid); const sets = setsOfSession(sid);
  const done = ses.exercises.filter((it) => sets.some((s) => s.exKey === it.key && s.exId === it.exId && s.type !== 'warmup'));
  const recs = done.map((it) => ({ it, r: recommendationFor(it, ses.loc) }));
  const u = units();
  sheet('מה כדאי לעשות בפעם הבאה', `${ses.deload ? '<div class="note info">אימון בשבוע הורדת עומס — לא משמש להמלצות התקדמות.</div>' : ''}${recs.map(({ it, r }) => {
    const t = S.targets[it.exId]; const st = t && t.at === ses.date ? t.status : null;
    return `<div class="card"><div class="row between"><h3>${h(EX[it.exId].he)}</h3>${st ? `<span class="pill ${st === 'rejected' ? 'warn' : 'ok'}">${{ accepted: 'התקבל', edited: 'נערך', rejected: 'נדחה' }[st]}</span>` : ''}</div>
      <p style="margin:2px 0"><b>${h(r.title)}</b></p><p class="small">${h(r.detail)}</p>
      ${r.target ? `<div class="target"><b>היעד המוצע:</b> ${targetText(EX[it.exId], r.target)}</div>` : ''}
      ${r.kind === 'pain' ? '' : r.target ? `<div class="row wrap" style="margin-top:8px"><button class="btn sm pri" data-act="recAcc" data-ex="${it.exId}" data-sid="${sid}">קבל</button><button class="btn sm" data-act="recEdit" data-ex="${it.exId}" data-sid="${sid}">ערוך</button><button class="btn sm" data-act="recRej" data-ex="${it.exId}" data-sid="${sid}">דחה</button>${r.alt ? `<button class="btn sm" data-act="recAlt" data-ex="${it.exId}" data-sid="${sid}">לעבור כבר ל־${toUnit(r.alt.load, u)} ${unitLabel(u)}</button>` : ''}</div>` : ''}
      ${whyBtn('progression')}</div>`; }).join('') || '<p class="muted">לא בוצעו סטי עבודה באימון הזה.</p>'}`);
  const rec = (exId) => recs.find((x) => x.it.exId === exId);
  const saveT = async (exId, patch) => { await setKV('targets', { ...S.targets, [exId]: { ...patch, at: ses.date, kind: rec(exId).r.kind } }); closeSheet(); showSummary(sid); };
  ACT.recAcc = (b) => saveT(b.dataset.ex, { ...rec(b.dataset.ex).r.target, status: 'accepted' });
  ACT.recRej = (b) => saveT(b.dataset.ex, { status: 'rejected' });
  ACT.recAlt = (b) => saveT(b.dataset.ex, { ...rec(b.dataset.ex).r.alt, status: 'edited' });
  ACT.recEdit = (b) => {
    const { it, r } = rec(b.dataset.ex); const ex = EX[it.exId]; const tg = r.target;
    sheet('עריכת היעד', `${ex.load !== 'band' ? `<label class="field"><span>${loadHint(ex.id)}</span><input id="tgW" type="number" step="any" inputmode="decimal" value="${toUnit(tg.load, u)}"></label>` : ''}
      <label class="field"><span>${ex.load === 'timed' ? 'שניות' : 'חזרות'} לכל סט (מופרד בפסיקים)</span><input id="tgR" type="text" inputmode="numeric" value="${tg.reps.join(', ')}"></label>
      <button class="btn pri big" data-act="tgSave">שמירה</button>`);
    ACT.tgSave = async () => { const w = document.getElementById('tgW'); const reps = document.getElementById('tgR').value.split(/[,\s]+/).map(Number).filter((n) => n > 0); closeSheet(); await saveT(it.exId, { load: w ? fromUnit(w.value, u) : 0, reps, status: 'edited' }); };
  };
}
ACT.showSummary = (el) => showSummary(el.dataset.id);
void planAt; void today;

// ---------- מה המאמן צריך לדעת על האימון הפתוח ----------
export function liveWorkout() {
  const ses = cur(); if (!ses) return null;
  const it = ses.exercises.find((e) => e.key === ses.focus) || ses.exercises[0]; if (!it) return { ses };
  if (UI.inWorkout && document.getElementById('inR')) readInputs();
  const ex = EX[it.exId]; const sets = setsOfSession(ses.id);
  const mine = sets.filter((x) => x.exKey === it.key && x.exId === it.exId);
  const t = getTimer();
  return { ses, it, ex, sets: mine, allSets: sets, entry: UI.entry && UI.entry.exKey === it.key ? UI.entry : prefill(ses, it),
    setNumber: Math.min(mine.filter((x) => x.type !== 'warmup').length + 1, it.sets), timer: t ? { kind: t.kind, secondsLeft: Math.round((t.endAt - Date.now()) / 1000) } : null,
    last: exposures(it.exId, ses.id)[0] || null, rec: recommendationFor(it, ses.loc, ses.id),
    swaps: swapCandidates(it, S.profile, eqFor(ses.loc), ses.exercises.map((e) => e.exId)).slice(0, 6) };
}
// עדכון ערכי הסט הקרוב (אחרי ״אשר שינוי״) — לא נשמר כסט עד שלוחצים ״שמור סט״
export function applyEntry({ load, reps }) {
  const ses = cur(); const it = ses.exercises.find((e) => e.key === ses.focus); const ex = EX[it.exId];
  if (!UI.entry || UI.entry.exKey !== it.key) UI.entry = prefill(ses, it);
  const field = ex.load === 'assisted' ? 'assist' : ['bodyweight', 'timed'].includes(ex.load) ? 'added' : ex.load === 'band' ? null : 'weight';
  if (field && load != null) UI.entry[field] = load;
  if (reps != null) UI.entry[ex.load === 'timed' ? 'seconds' : 'reps'] = reps;
  saveEntry(ses);
  // גם השדות שעל המסך — כדי שקריאה הבאה שלהם לא תחזיר את הערך הישן
  const w = document.getElementById('inW'); const r = document.getElementById('inR');
  if (w && field && load != null) w.value = toUnit(load, units());
  if (r && reps != null) r.value = reps;
}
export async function swapToday(exId) {
  const ses = cur(); const it = ses.exercises.find((e) => e.key === ses.focus);
  const before = structuredClone(ses.exercises);
  Object.assign(it, { swappedFrom: it.swappedFrom || it.exId, exId });
  await updateSession(ses, { exercises: ses.exercises }); pushUndo({ type: 'swap', ses, before }); UI.entry = null;
}
