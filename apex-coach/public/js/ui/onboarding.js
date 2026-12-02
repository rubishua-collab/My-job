// שאלון פתיחה: מסך אחד בכל פעם, חזרה אחורה, שמירה והמשך מאוחר יותר. שאלות המשך רק כשהן רלוונטיות.
import { S, setKV, saveProfile, previewPlan, planAt, today, db } from '../store.js';
import { ACT, UI, h, sheet, closeSheet, whyBtn, toast } from './common.js';
import { GOALS, EXPERIENCE, diffPlans, splitLabel, templateMinutes, userLevel } from '../engine/plan.js';
import { EX, EXERCISES, MUSCLES, EQUIPMENT, HOME_EQUIPMENT, GYM_ONLY, LIMITS } from '../engine/exercises.js';
import { DAYS_HE, addDays, weekStart } from '../engine/util.js';
import { daysBtn } from './days.js';

const GOAL_DESC = { cut: 'לרדת בשומן ולשמור על השריר והכוח', mass: 'לבנות שריר', strength: 'להרים יותר בתרגילים המרכזיים', maintain: 'לשמור על מה שיש בפחות זמן', general: 'להרגיש חזק ובכושר', return: 'לחזור בהדרגה אחרי תקופה בלי אימונים' };
const KNOWN = ['goblet_squat', 'bb_squat', 'leg_press', 'db_rdl', 'bb_rdl', 'deadlift', 'db_bench', 'bb_bench', 'pushup', 'lat_pulldown', 'pullup', 'db_row', 'cable_row', 'db_ohp', 'db_lateral', 'db_curl', 'pushdown', 'plank', 'bb_hip_thrust', 'split_squat'];
const HEALTH = [
  ['heart', 'האם רופא אמר לך פעם שיש לך מחלת לב או לחץ דם גבוה?', 'stop'],
  ['chest', 'האם הרגשת כאב בחזה במנוחה, בפעילות יומיומית או במאמץ בחודשים האחרונים?', 'stop'],
  ['dizzy', 'האם בשנה האחרונה איבדת שיווי משקל בגלל סחרחורת, או איבדת הכרה?', 'stop'],
  ['doctor', 'האם רופא אמר לך להתאמן רק בהשגחה רפואית?', 'stop'],
  ['chronic', 'האם יש לך מצב רפואי כרוני אחר (למשל סוכרת, אסתמה, אוסטאופורוזיס), או שאת/ה נוטל/ת תרופות קבועות?', 'consult'],
  ['joint', 'האם יש לך כעת בעיה בעצם, במפרק או בשריר שעלולה להחמיר בפעילות?', 'joint'],
];
const SPECIAL = { none: 'אף אחד מאלה', pregnancy: 'היריון או אחרי לידה (עד שנה)', injury: 'חזרה מפציעה או מניתוח בשנה האחרונה' };

export function emptyProfile() {
  return { goal: null, goal2: null, emphasis: [], age: null, experience: null, recentFreq: null, lastWorkout: null, known: [], height: null, weight: null, trackWeight: false,
    daysPerWeek: 3, availableDays: [0, 1, 2, 3, 4, 5, 6], restDays: [6], durations: {}, defaultDuration: 45, cardioIncluded: false, cardioMin: 10, cardioType: 'none',
    location: null, dayLocation: {}, equipProfiles: { home: { items: [], adjustable: false, dbWeights: [], dbMax: null, dbStep: 2 }, gym: { items: [] } },
    likes: [], dislikes: [], machinePref: 'none', limits: [], health: {}, special: 'none', cleared: false };
}
const P = () => S.draft;
const canDays = (p) => p.availableDays.filter((d) => !p.restDays.includes(d));

const STEPS = [
  { id: 'goal', group: 'מטרה', title: 'מה המטרה העיקרית שלך?', ok: (p) => !!p.goal, body: (p) => Object.entries(GOALS).map(([k, v]) => opt('goal', k, v, GOAL_DESC[k], p.goal === k)).join('') },
  { id: 'goal2', group: 'מטרה', title: 'מטרה משנית ושרירים להדגשה', optional: true, body: (p) => `<p class="muted">לא חובה. אפשר לדלג.</p><h3>מטרה משנית</h3><div class="chips">${Object.entries(GOALS).filter(([k]) => k !== p.goal && k !== 'return').map(([k, v]) => chip('goal2', k, v, p.goal2 === k)).join('')}</div>
      <h3 style="margin-top:16px">שרירים שרוצים להדגיש (עד 2)</h3><div class="chips">${Object.entries(MUSCLES).map(([k, v]) => chip('emphasis', k, v, p.emphasis.includes(k), 'toggle')).join('')}</div>
      <p class="small muted">שריר בדגש מקבל עדיפות וסט נוסף. נראה לך מאיפה מגיע הזמן הנוסף.</p>` },
  { id: 'exp', group: 'ניסיון', title: 'קצת עליך', ok: (p) => p.age >= 1 && !!p.experience, body: (p) => `${num('age', 'גיל', p.age, 14, 99)}
      ${p.age && p.age < 18 ? '<div class="note bad">התוכנית הכללית מיועדת למבוגרים (18 ומעלה). לבני נוער מומלץ להתאמן בהדרכת מאמן מוסמך ובתיאום עם ההורים.</div>' : ''}
      <h3>כמה ניסיון יש לך באימוני כוח?</h3>${Object.entries(EXPERIENCE).map(([k, v]) => opt('experience', k, v, '', p.experience === k)).join('')}` },
  { id: 'recent', group: 'ניסיון', title: 'מה עשית בפועל לאחרונה?', when: (p) => p.experience && p.experience !== 'none', ok: (p) => p.recentFreq != null && !!p.lastWorkout,
    body: (p) => `<h3>כמה פעמים בשבוע התאמנת בחודש האחרון?</h3><div class="chips">${[0, 1, 2, 3, 4, 5, 6].map((n) => chip('recentFreq', n, n === 6 ? '6+' : String(n), p.recentFreq === n, 'num')).join('')}</div>
      <h3 style="margin-top:16px">מתי היה האימון האחרון?</h3>${[['week', 'בשבוע האחרון'], ['month', 'בחודש האחרון'], ['3months', 'לפני 1–3 חודשים'], ['year', 'לפני 3–12 חודשים'], ['longer', 'לפני יותר משנה']].map(([k, v]) => opt('lastWorkout', k, v, '', p.lastWorkout === k)).join('')}` },
  { id: 'known', group: 'ניסיון', title: 'אילו תרגילים מוכרים לך?', optional: true, when: (p) => p.experience && p.experience !== 'none',
    body: (p) => `<p class="muted">נעדיף תרגילים שכבר יודעים לבצע.</p><div class="chips">${KNOWN.map((id) => chip('known', id, EX[id].he, p.known.includes(id), 'toggle')).join('')}</div>` },
  { id: 'body', group: 'גוף', title: 'גובה, משקל ומדידות', optional: true, body: (p) => `<p class="muted">לבחירה בלבד. הנתונים פרטיים, ואפשר להסתיר אותם בכל מסך.</p>
      <div class="split2">${num('height', 'גובה (ס״מ)', p.height, 120, 230)}${num('weight', 'משקל (ק״ג)', p.weight, 30, 300)}</div>
      ${toggle('trackWeight', 'לעקוב אחרי משקל הגוף (ממוצע שבועי)', p.trackWeight)}
      <p class="small muted">שקילה בודדת לא משנה את התוכנית — נציג ממוצע שבועי מהימים שנמדדו בפועל.</p>` },
  { id: 'days', group: 'זמן', title: 'כמה זמן באמת עומד לרשותך?', ok: (p) => canDays(p).length >= 1, body: (p) => `<h3>כמה אימונים בשבוע?</h3><div class="chips">${[1, 2, 3, 4, 5, 6].map((n) => chip('daysPerWeek', n, String(n), p.daysPerWeek === n, 'num')).join('')}</div>
      <h3 style="margin-top:16px">באילו ימים אפשר להתאמן?</h3><div class="chips">${DAYS_HE.map((d, i) => chip('availableDays', i, d, p.availableDays.includes(i), 'toggleNum')).join('')}</div>
      <h3 style="margin-top:16px">ימי מנוחה קבועים</h3><p class="small muted">ימים שבהם בטוח לא מתאמנים. נשמור אותם פנויים גם כשמזיזים אימון.</p><div class="chips">${DAYS_HE.map((d, i) => chip('restDays', i, d, p.restDays.includes(i), 'toggleNum')).join('')}</div>
      ${canDays(p).length < p.daysPerWeek ? `<div class="note warn">יש ${canDays(p).length} ימים אפשריים בלבד, ולכן נתכנן ${canDays(p).length} אימונים.</div>` : ''}` },
  { id: 'dur', group: 'זמן', title: 'משך האימון בכל יום', body: (p) => `<p class="muted">אפשר לקבוע משך שונה לכל יום, למשל 60 דקות ביום ראשון ו־30 ביום רביעי.</p>
      ${canDays(p).map((d) => `<div class="row between" style="margin:8px 0"><b>${DAYS_HE[d]}</b>${stepper('dur', d, (p.durations[d] ?? p.defaultDuration), 'דק׳')}</div>`).join('')}
      <h3 style="margin-top:16px">האם הזמן הזה כולל אירובי?</h3><div class="chips">${chip('cardioIncluded', 'yes', 'כן, חלק מהזמן הוא אירובי', p.cardioIncluded, 'bool')}${chip('cardioIncluded', 'no', 'לא, רק כוח', !p.cardioIncluded, 'bool')}</div>
      ${p.cardioIncluded ? `<div class="row between" style="margin:12px 0"><b>דקות אירובי בכל אימון</b>${stepper('cardioMin', 0, p.cardioMin, 'דק׳')}</div>` : ''}` },
  { id: 'where', group: 'מקום וציוד', title: 'איפה מתאמנים?', ok: (p) => !!p.location, body: (p) => `${[['gym', 'חדר כושר'], ['home', 'בית'], ['mixed', 'שילוב — בית וחדר כושר']].map(([k, v]) => opt('location', k, v, '', p.location === k)).join('')}
      ${p.location === 'mixed' ? `<h3>איפה בכל יום?</h3>${canDays(p).map((d) => `<div class="row between" style="margin:6px 0"><b>${DAYS_HE[d]}</b><div class="chips">${chip('dayLoc:' + d, 'home', 'בית', (p.dayLocation[d] || 'gym') === 'home')}${chip('dayLoc:' + d, 'gym', 'חדר כושר', (p.dayLocation[d] || 'gym') === 'gym')}</div></div>`).join('')}` : ''}` },
  { id: 'homeEq', group: 'מקום וציוד', title: 'איזה ציוד יש בבית?', when: (p) => p.location === 'home' || p.location === 'mixed', body: (p) => homeEq(p) },
  { id: 'gymEq', group: 'מקום וציוד', title: 'מה יש בחדר הכושר?', optional: true, when: (p) => p.location === 'gym' || p.location === 'mixed', body: (p) => {
      const g = p.equipProfiles.gym.items; const all = !g.length;
      return `<p class="muted">ברירת המחדל: הכול זמין. אם חסר משהו — אפשר לסמן כאן ציוד שאין.</p><div class="chips">${Object.entries(EQUIPMENT).map(([k, v]) => chip('gymEq', k, v, all || g.includes(k), 'toggle')).join('')}</div>`; } },
  { id: 'prefs', group: 'העדפות', title: 'מה מתאים לך אישית?', optional: true, body: (p) => `${p.location !== 'home' ? `<h3>מכונות או משקולות חופשיות?</h3><div class="chips">${[['machines', 'מעדיף/ה מכונות'], ['free', 'מעדיף/ה משקולות'], ['none', 'לא משנה לי']].map(([k, v]) => chip('machinePref', k, v, p.machinePref === k)).join('')}</div>` : ''}
      <h3 style="margin-top:16px">אירובי מועדף</h3><div class="chips">${[['walk', 'הליכה'], ['bike', 'אופניים'], ['run', 'ריצה'], ['row', 'חתירה'], ['elliptical', 'אליפטיקל'], ['none', 'בלי אירובי']].map(([k, v]) => chip('cardioType', k, v, p.cardioType === k)).join('')}</div>
      <h3 style="margin-top:16px">תרגילים אהובים ותרגילים להימנע מהם</h3><p class="small muted">לחיצה אחת: ❤ אוהב/ת · לחיצה שנייה: ✕ להימנע · שלישית: ביטול</p>
      <input type="search" placeholder="חיפוש תרגיל" data-chg="obFilter" value="${h(UI.obFilter || '')}" aria-label="חיפוש תרגיל">
      <div class="chips" style="margin-top:8px">${EXERCISES.filter((e) => !UI.obFilter || e.he.includes(UI.obFilter) || e.en.toLowerCase().includes(UI.obFilter.toLowerCase())).slice(0, 40).map((e) => { const s = p.likes.includes(e.id) ? '❤ ' : p.dislikes.includes(e.id) ? '✕ ' : ''; return `<button class="chip ${s ? 'on' : ''}" data-act="obLike" data-id="${e.id}">${s}${h(e.he)}</button>`; }).join('')}</div>` },
  { id: 'limits', group: 'העדפות', title: 'מגבלות תנועה', optional: true, body: (p) => `<p class="muted">סמנו רק מה שרלוונטי. לא נשלב תרגילים שמתנגשים עם מה שסומן.</p>${Object.entries(LIMITS).map(([k, v]) => `<button class="opt ${p.limits.includes(k) ? 'on' : ''}" data-act="obSet" data-k="limits" data-v="${k}" data-t="toggle"><b>${h(v)}</b></button>`).join('')}` },
  { id: 'health', group: 'בריאות', title: 'סינון בריאותי קצר', ok: (p) => HEALTH.every(([k]) => p.health[k] != null) && !!p.special, body: (p) => `<p class="muted">כמה שאלות לפני שמתחילים. ${whyBtn('screening', 'למה שואלים?')}</p>
      ${HEALTH.map(([k, q]) => `<div class="card"><p style="margin:0 0 8px">${h(q)}</p><div class="chips">${chip('health:' + k, 'yes', 'כן', p.health[k] === true, 'bool')}${chip('health:' + k, 'no', 'לא', p.health[k] === false, 'bool')}</div></div>`).join('')}
      <div class="card"><p style="margin:0 0 8px">האם אחד מאלה נכון לגביך כעת?</p>${Object.entries(SPECIAL).map(([k, v]) => opt('special', k, v, '', p.special === k)).join('')}</div>
      ${healthNotes(p)}` },
  { id: 'result', group: null, title: 'זו התוכנית שבנינו עבורך', body: (p) => resultBody(p) },
];

function healthNotes(p) {
  const stop = HEALTH.filter(([k, , t]) => t === 'stop' && p.health[k]).length; const out = [];
  if (stop || p.special !== 'none') {
    out.push(`<div class="note bad"><b>נדרש בירור לפני המלצה.</b> ${stop ? 'לפי התשובות שסימנת, מומלץ לקבל אישור מרופא לפני שמתחילים תוכנית אימוני כוח. ' : ''}${p.special === 'pregnancy' ? 'בהיריון ואחרי לידה נדרשת תוכנית שמותאמת על ידי איש מקצוע; התוכן כאן כללי ואינו מותאם לתקופה הזו. ' : ''}${p.special === 'injury' ? 'בחזרה מפציעה או מניתוח נדרשת הנחיה של פיזיותרפיסט או רופא; התוכנית הכללית אינה תוכנית שיקום. ' : ''}
      אפשר לשמור את השאלון ולחזור אחרי הבירור.</div>
      <button class="opt ${p.cleared ? 'on' : ''}" data-act="obSet" data-k="cleared" data-v="1" data-t="flip"><b>קיבלתי אישור מאיש מקצוע להתאמן בתוכנית כללית</b><small>הסימון נשמר בפרופיל ואפשר לשנות אותו</small></button>`);
  }
  if (p.health.chronic) out.push('<div class="note warn">כדאי להתייעץ עם הרופא המטפל לגבי עצימות מתאימה. אפשר להמשיך, ולהתחיל במאמץ נוח.</div>');
  if (p.health.joint) out.push('<div class="note warn">מומלץ לברר עם פיזיותרפיסט מה מותר. בינתיים כדאי לסמן את מגבלות התנועה הרלוונטיות בשלב הקודם, ולעצור כל תרגיל שמעורר כאב.</div>');
  return out.join('');
}
export function blockedByHealth(p) {
  const stop = HEALTH.some(([k, , t]) => t === 'stop' && p.health[k]);
  return (p.age && p.age < 18) || ((stop || p.special !== 'none') && !p.cleared);
}

function homeEq(p) {
  const hm = p.equipProfiles.home;
  const dbs = hm.items.includes('dumbbells');
  const common = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 12, 12.5, 14, 15, 16, 17.5, 18, 20, 22, 22.5, 24, 25, 27.5, 30, 32.5, 35, 40];
  return `<div class="chips">${HOME_EQUIPMENT.map((k) => chip('homeEq', k, EQUIPMENT[k], hm.items.includes(k), 'toggle')).join('')}</div>
    <p class="small muted">תרגילים במשקל גוף תמיד זמינים.</p>
    ${dbs ? `<div class="card"><h3>משקולות יד</h3><div class="chips">${chip('dbType', 'fixed', 'זוגות קבועים', !hm.adjustable)}${chip('dbType', 'adj', 'מתכווננות', hm.adjustable)}</div>
      ${hm.adjustable ? `<div class="split2">${num('dbMax', 'המשקל המרבי לכל יד (ק״ג)', hm.dbMax, 2, 60)}<label class="field"><span>מדרגת משקל</span><select data-chg="obDbStep">${[1, 1.25, 2, 2.5].map((s) => `<option value="${s}" ${hm.dbStep === s ? 'selected' : ''}>${s} ק״ג</option>`).join('')}</select></label></div>`
        : `<p class="small">אילו משקלים יש לך? (ק״ג לכל משקולת)</p><div class="chips">${common.map((w) => chip('dbW', w, String(w), hm.dbWeights.includes(w), 'toggleNum')).join('')}</div>`}
      <p class="small muted">כך נדע מה המדרגה הבאה שבאמת זמינה כשמגיע הזמן להעלות משקל.</p></div>` : ''}`;
}

// ---------- רכיבים ----------
function opt(k, v, title, sub, on) { return `<button class="opt ${on ? 'on' : ''}" data-act="obSet" data-k="${k}" data-v="${v}"><b>${h(title)}</b>${sub ? `<small>${h(sub)}</small>` : ''}</button>`; }
function chip(k, v, label, on, t = 'single') { return `<button class="chip ${on ? 'on' : ''}" data-act="obSet" data-k="${k}" data-v="${v}" data-t="${t}" aria-pressed="${on}">${h(label)}</button>`; }
function num(k, label, v, min, max) { return `<label class="field"><span>${h(label)}</span><input type="number" inputmode="decimal" min="${min}" max="${max}" value="${v ?? ''}" data-chg="obNum" data-k="${k}"></label>`; }
function toggle(k, label, on) { return `<button class="opt ${on ? 'on' : ''}" data-act="obSet" data-k="${k}" data-v="1" data-t="flip"><b>${on ? '✓ ' : ''}${h(label)}</b></button>`; }
function stepper(k, d, v, unit) { return `<div class="row"><button class="btn sm" data-act="obStep" data-k="${k}" data-d="${d}" data-s="-5" aria-label="פחות">−</button><b style="min-width:72px;text-align:center">${v} ${unit}</b><button class="btn sm" data-act="obStep" data-k="${k}" data-d="${d}" data-s="5" aria-label="יותר">+</button></div>`; }

function visibleSteps(p) { return STEPS.filter((s) => !s.when || s.when(p)); }

export function renderOnboarding() {
  const p = P(); const steps = visibleSteps(p);
  let i = steps.findIndex((s) => s.id === UI.obStep); if (i < 0) i = 0;
  const st = steps[i]; UI.obStep = st.id;
  const isRes = st.id === 'result'; const pct = Math.round((i / (steps.length - 1)) * 100);
  const blocked = st.id === 'health' && blockedByHealth(p);
  const okNext = (!st.ok || st.ok(p)) && !(st.id === 'exp' && p.age && p.age < 18);
  return `<div class="top"><h1><b>APEX</b> Coach AI</h1>${UI.obMode === 'edit' ? '<button class="btn sm" data-act="obCancel">ביטול עריכה</button>' : `<button class="btn sm ghost" data-act="obSaveLater">שמור והמשך מאוחר יותר</button>`}</div>
  <div class="progressBar" aria-label="התקדמות בשאלון"><i style="width:${pct}%"></i></div>
  ${UI.obNote && i === 0 ? `<div class="note info">${h(UI.obNote)}</div>` : ''}${i === 0 && UI.obMode !== 'edit' ? '<p class="muted">כמה שאלות קצרות, ונבנה תוכנית שמתאימה לזמן, לציוד ולמטרה שלך. אפשר לחזור אחורה בכל שלב.</p>' : ''}
  <h2>${h(st.title)}</h2>
  <div>${st.body(p)}</div>
  ${isRes ? '' : `<div class="obFoot">${i > 0 ? '<button class="btn" data-act="obBack">→ חזרה</button>' : ''}
    ${UI.obReturn && UI.obReturn !== st.id ? `<button class="btn pri" data-act="obToResult" ${okNext ? '' : 'disabled'}>חזרה לתוכנית ולראות מה השתנה</button>` : `<button class="btn pri" data-act="obNext" ${okNext && !blocked ? '' : 'disabled'}>${st.optional ? 'המשך (או דלג)' : 'המשך ←'}</button>`}</div>`}`;
}

function resultBody(p) {
  if (blockedByHealth(p)) return '<div class="note bad">לפני שנמליץ על תוכנית, נדרש בירור מקצועי לפי התשובות בסינון הבריאותי.</div><button class="btn" data-act="obJump" data-to="health">חזרה לסינון</button>';
  const plan = previewPlan(p); UI.obPreview = plan;
  const prev = UI.obPrevPreview; const diff = prev ? diffPlans(prev, plan) : (UI.obMode === 'edit' && planAt() ? diffPlans(planAt(), plan) : []);
  const days = plan.trainingDays;
  return `${diff.length ? `<div class="note info"><b>מה השתנה:</b><ul>${diff.map((d) => `<li>${h(d)}</li>`).join('')}</ul></div>` : (prev ? '<div class="note ok">התשובה עודכנה. התוכנית לא השתנתה.</div>' : '')}
  <div class="card"><h3>למה כך?</h3>${plan.explanation.map((l) => `<p style="margin:4px 0">${h(l)}</p>`).join('')}${whyBtn('plan_goal')}</div>
  <div class="card"><div class="row between wrap"><h3 style="margin:0">השבוע הראשון${plan.adaptation ? ' · שבוע הסתגלות' : ''}</h3>${daysBtn(plan.trainingDays.length, 'draft')}</div><div class="week">${DAYS_HE.map((d, wd) => { const t = plan.schedule[wd] != null ? plan.templates[plan.schedule[wd]] : null; return `<div class="d ${t ? 't' : 'rest'}"><b>${d}</b><br>${t ? `${h(t.name.replace(' (' + d + ')', ''))}<br>${templateMinutes(t)} דק׳` : (p.restDays.includes(wd) ? 'מנוחה קבועה' : 'מנוחה')}</div>`; }).join('')}</div>
  <p class="small muted">חלוקה: ${splitLabel(plan.split)}</p></div>
  ${days.map((wd) => { const t = plan.templates[plan.schedule[wd]]; return `<div class="card"><h3>${DAYS_HE[wd]} · ${h(t.name)} · כ־${templateMinutes(t)} דק׳${t.cardioMin ? ` (כולל ${t.cardioMin} דק׳ אירובי)` : ''}</h3>
    ${t.items.map((it, n) => `<div class="exRow"><div class="exNum">${n + 1}</div><div class="grow"><b>${h(EX[it.exId].he)}</b><div class="small muted">${MUSCLES[EX[it.exId].primary]} · ${it.sets} סטים × ${it.repMin}–${it.repMax}${EX[it.exId].load === 'timed' ? ' שנ׳' : ''}</div></div></div>`).join('')}
    ${(() => { const g = {}; t.removed.filter((r) => r.exId).forEach((r) => { (g[r.why] = g[r.why] || []).push(EX[r.exId].he); }); return Object.entries(g).map(([w, l]) => `<p class="small muted">לא נכלל (${h(w)}): ${l.map(h).join(', ')}</p>`).join(''); })()}</div>`; }).join('')}
  ${userLevel(p) === 1 ? `<div class="note info"><b>איך בוחרים משקל ראשון?</b> בוחרים משקל שאיתו אפשר להשלים את כל החזרות ולהרגיש שנשארו עוד 3–4 חזרות טובות. אם קל מדי — מוסיפים משקל בסט הבא. אין צורך לבדוק משקל מרבי. ${whyBtn('beginner', 'עוד')}</div>` : ''}
  <div class="card"><h3>רוצה לשנות תשובה?</h3><div class="chips">${[['goal', 'מטרה'], ['exp', 'ניסיון'], ['days', 'ימים'], ['dur', 'משך'], ['where', 'מקום'], ['homeEq', 'ציוד בבית'], ['prefs', 'העדפות'], ['limits', 'מגבלות']].filter(([s]) => visibleSteps(p).some((x) => x.id === s)).map(([s, l]) => `<button class="chip" data-act="obJump" data-to="${s}">${l}</button>`).join('')}</div></div>
  <div class="obFoot"><button class="btn pri big" data-act="obFinish">${UI.obMode === 'edit' ? 'שמור את השינויים' : 'זה מתאים לי — מתחילים'}</button></div>`;
}

// ---------- פעולות ----------
async function persist() { await db.kvSet('draft', { profile: S.draft, step: UI.obStep, mode: UI.obMode }); } // לא דרך setKV: S.draft מחזיק את הפרופיל עצמו
ACT.obSet = async (el) => {
  const p = P(); const { k, v, t } = el.dataset;
  if (k.startsWith('health:')) p.health[k.slice(7)] = v === 'yes';
  else if (k.startsWith('dayLoc:')) p.dayLocation[k.slice(7)] = v;
  else if (k === 'homeEq') { const a = p.equipProfiles.home.items; p.equipProfiles.home.items = a.includes(v) ? a.filter((x) => x !== v) : [...a, v]; }
  else if (k === 'gymEq') { const all = Object.keys(EQUIPMENT); let a = p.equipProfiles.gym.items.length ? p.equipProfiles.gym.items : all; a = a.includes(v) ? a.filter((x) => x !== v) : [...a, v]; p.equipProfiles.gym.items = a.length === all.length ? [] : a; }
  else if (k === 'dbType') p.equipProfiles.home.adjustable = v === 'adj';
  else if (k === 'dbW') { const a = p.equipProfiles.home.dbWeights; const n = Number(v); p.equipProfiles.home.dbWeights = a.includes(n) ? a.filter((x) => x !== n) : [...a, n].sort((x, y) => x - y); p.equipProfiles.home.dbMax = Math.max(0, ...p.equipProfiles.home.dbWeights) || null; }
  else if (t === 'toggle') { const a = p[k]; p[k] = a.includes(v) ? a.filter((x) => x !== v) : (k === 'emphasis' && a.length >= 2 ? [a[1], v] : [...a, v]); }
  else if (t === 'toggleNum') { const n = Number(v); const a = p[k]; p[k] = a.includes(n) ? a.filter((x) => x !== n) : [...a, n].sort(); if (k === 'restDays' && p.restDays.includes(n)) p.availableDays = p.availableDays.filter((x) => x !== n); if (k === 'availableDays' && p.availableDays.includes(n)) p.restDays = p.restDays.filter((x) => x !== n); }
  else if (t === 'num') p[k] = Number(v);
  else if (t === 'bool') p[k] = v === 'yes';
  else if (t === 'flip') p[k] = !p[k];
  else p[k] = p[k] === v && k === 'goal2' ? null : v;
  if (k === 'goal' && p.goal2 === v) p.goal2 = null;
  UI.rerender(); await persist();
};
ACT.obNum = async (el) => {
  const p = P(); const k = el.dataset.k; const n = el.value === '' ? null : Number(el.value);
  if (k === 'dbMax') p.equipProfiles.home.dbMax = n; else p[k] = n;
  UI.rerender(); await persist();
};
ACT.obDbStep = async (el) => { P().equipProfiles.home.dbStep = Number(el.value); await persist(); };
ACT.obStep = async (el) => {
  const p = P(); const s = Number(el.dataset.s);
  if (el.dataset.k === 'dur') { const d = el.dataset.d; p.durations[d] = Math.max(15, Math.min(150, (p.durations[d] ?? p.defaultDuration) + s)); }
  else p.cardioMin = Math.max(5, Math.min(60, p.cardioMin + s));
  UI.rerender(); await persist();
};
ACT.obLike = async (el) => {
  const p = P(); const id = el.dataset.id;
  if (p.likes.includes(id)) { p.likes = p.likes.filter((x) => x !== id); p.dislikes.push(id); }
  else if (p.dislikes.includes(id)) p.dislikes = p.dislikes.filter((x) => x !== id);
  else p.likes.push(id);
  UI.rerender(); await persist();
};
ACT.obFilter = (el) => { UI.obFilter = el.value.trim(); UI.rerender(); const i = document.querySelector('[data-chg=obFilter]'); if (i) { i.focus(); i.setSelectionRange(i.value.length, i.value.length); } };
function move(delta) { const steps = visibleSteps(P()); const i = steps.findIndex((s) => s.id === UI.obStep); UI.obStep = steps[Math.max(0, Math.min(steps.length - 1, i + delta))].id; }
ACT.obNext = async () => { move(1); UI.rerender(); await persist(); window.scrollTo(0, 0); };
ACT.obBack = async () => { move(-1); UI.rerender(); await persist(); window.scrollTo(0, 0); };
ACT.obJump = async (el) => { UI.obPrevPreview = UI.obPreview; UI.obReturn = 'result'; UI.obStep = el.dataset.to; UI.rerender(); await persist(); window.scrollTo(0, 0); };
ACT.obToResult = async () => { UI.obStep = 'result'; UI.obReturn = null; UI.rerender(); await persist(); window.scrollTo(0, 0); };
ACT.obSaveLater = async () => { await persist(); toast('השאלון נשמר. אפשר לחזור ולהמשיך מאותה נקודה.'); };
ACT.obCancel = async () => { UI.mode = 'main'; S.draft = null; await db.kvSet('draft', null); UI.rerender(); };
ACT.obFinish = async () => {
  const p = structuredClone(P());
  const goalChanged = UI.obMode === 'edit' && S.profile && S.profile.goal !== p.goal;
  const done = async (from) => { await saveProfile(p, from); S.draft = null; await db.kvSet('draft', null); UI.mode = 'main'; UI.tab = UI.obMode === 'edit' ? 'plan' : 'today'; UI.obMode = null; UI.obPrevPreview = null; UI.obReturn = null; UI.rerender(); toast('התוכנית נשמרה'); };
  if (goalChanged) {
    const nextWeek = addDays(weekStart(today()), 7);
    sheet('ממתי להחליף מטרה?', `<p>כל היסטוריית הביצועים נשמרת. אימונים שכבר בוצעו לא משתנים.</p>
      <button class="opt" data-act="obGoalFrom" data-from="${nextWeek}"><b>מהשבוע הבא (מומלץ)</b><small>השבוע הנוכחי ממשיך לפי התוכנית הקיימת</small></button>
      <button class="opt" data-act="obGoalFrom" data-from="${today()}"><b>כבר מהיום</b></button>`);
    ACT.obGoalFrom = async (el) => { closeSheet(); await done(el.dataset.from); };
    return;
  }
  await done(today());
};

export function startOnboarding(mode = 'new') {
  UI.mode = 'onboarding'; UI.obMode = mode; UI.obPrevPreview = null; UI.obReturn = null;
  if (mode === 'edit') { S.draft = structuredClone(S.profile); UI.obStep = 'result'; }
  else if (S.draft) { /* ממשיכים מאיפה שעצרנו */ }
  else { S.draft = emptyProfile(); UI.obStep = 'goal'; }
}
export function resumeDraft(d) { S.draft = d.profile; UI.obStep = d.step || 'goal'; UI.obMode = d.mode || 'new'; UI.mode = 'onboarding'; }
