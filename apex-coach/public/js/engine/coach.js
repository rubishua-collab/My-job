// המאמן: עונה מתוך הפרופיל והיומן האמיתי לפי כללים שקופים. כל שינוי מוצע מוחזר כהצעה לאישור — לא מבוצע לבד.
import { S, today, planAt, plannedFor, exposures, recommendationFor, weekStats, fatigueCheck, doneSessions, setsOfSession, missedThisWeek, freeDaysForMove } from '../store.js';
import { EX, EXERCISES, MUSCLES } from './exercises.js';
import { GOALS, shortenTemplate, ROLE_LABEL, userLevel, templateMinutes, swapCandidates, equipmentFor } from './plan.js';
import { weekStart, addDays, fmtDate, DAYS_HE } from './util.js';

const norm = (s) => s.replace(/[״"׳']/g, '').replace(/\s+/g, ' ').trim();
function findExercise(q) {
  const n = norm(q); let best = null;
  for (const e of EXERCISES) { const name = norm(e.he); if (n.includes(name) && (!best || name.length > norm(best.he).length)) best = e; }
  if (best) return best;
  for (const e of EXERCISES) { const first = norm(e.he).split(' ').slice(0, 2).join(' '); if (first.length > 3 && n.includes(first)) return e; }
  return null;
}
function findMuscle(q) { return Object.entries(MUSCLES).find(([, v]) => q.includes(v))?.[0] || (q.includes('רגליים') ? 'quads' : q.includes('ידיים') ? 'biceps' : null); }
export function parseMinutes(q) {
  if (/חצי שעה/.test(q)) return 30; if (/רבע שעה/.test(q)) return 15; if (/שלושת רבעי/.test(q)) return 45;
  const m = q.match(/(\d{2,3})\s*(דק|דקות|min)?/); if (m) return Number(m[1]);
  if (/שעה/.test(q)) return 60; return null;
}
function todayTemplate() { const p = plannedFor(today()); return p && ['planned', 'movedIn'].includes(p.status) ? p : null; }
function allPlanItems() { const plan = planAt(today()); return Object.values(plan.templates).flatMap((t) => t.items.map((it) => ({ it, t }))); }

export function answer(qRaw) {
  const q = norm(qRaw); const p = S.profile; const ex = findExercise(q);
  // למה התרגיל הזה?
  if (/למה.*(בחר|התרגיל|תרגיל|יש לי)/.test(q) && !/משקל|נשאר|עלה/.test(q)) {
    const found = ex ? allPlanItems().find((x) => x.it.exId === ex.id) : (todayTemplate() ? { it: todayTemplate().template.items[0], t: todayTemplate().template } : allPlanItems()[0]);
    if (!found) return { text: ex ? `${ex.he} לא נמצא כרגע בתוכנית שלך.` : 'לא מצאתי את התרגיל בתוכנית. אפשר לכתוב את שמו, למשל ״למה בחרת לי סקוואט גביע?״' };
    const e = EX[found.it.exId]; const why = [];
    why.push(`${e.he} ממלא בתוכנית את התפקיד ״${ROLE_LABEL[found.it.role]}״ באימון ${found.t.name}, ועובד בעיקר על ${MUSCLES[e.primary]}${e.secondary.length ? ` (ובעקיפין: ${e.secondary.map((m) => MUSCLES[m]).join(', ')})` : ''}.`);
    if (found.it.main) why.push('זה תרגיל מרכזי, ולכן הוא בתחילת האימון.');
    if ((p.likes || []).includes(e.id)) why.push('סימנת אותו כתרגיל אהוב.');
    if ((p.known || []).includes(e.id)) why.push('סימנת שהוא מוכר לך.');
    if (found.t.loc === 'home') why.push(`הוא אפשרי עם הציוד שסימנת בבית${e.equip.length ? ` (${e.equip.map((q2) => ({ dumbbells: 'משקולות יד', bench: 'ספסל', bands: 'גומיות' }[q2] || q2)).join(', ')})` : ' — בלי ציוד'}.`);
    if (userLevel(p) === 1 && e.level === 1) why.push('הוא מתאים למתחילים וקל ללמוד אותו.');
    if (p.machinePref === 'machines' && /M$|press$|pulldown|legPress|legExt|legCurl/.test(e.equip.join())) why.push('העדפת מכונות.');
    if ((p.limits || []).length) why.push('הוא לא מתנגש עם מגבלות התנועה שסימנת.');
    why.push(`המרשם: ${found.it.sets} סטים × ${found.it.repMin}–${found.it.repMax}, מנוחה ${Math.round(found.it.rest / 6) / 10} דק׳ — לפי המטרה (${GOALS[p.goal]}) ורמת הניסיון.`);
    return { text: why.join(' '), topic: 'plan_goal' };
  }
  // למה המשקל נשאר זהה?
  if (/(משקל|עומס).*(נשאר|זהה|לא עלה|לא עולה|אותו)|למה לא (להעלות|עלי)/.test(q)) {
    let target = ex;
    if (!target) { const last = doneSessions().sort((a, b) => b.startedAt - a.startedAt)[0]; if (last) { const s = setsOfSession(last.id)[0]; if (s) target = EX[s.exId]; } }
    if (!target) return { text: 'עוד אין אימונים ביומן, ולכן אין עדיין המלצה למשקל. אחרי האימון הראשון אסביר כל המלצה במספרים.' };
    const item = allPlanItems().find((x) => x.it.exId === target.id)?.it || { exId: target.id, sets: 3, repMin: 8, repMax: 12, rirLo: 1, rirHi: 3 };
    const r = recommendationFor(item, (allPlanItems().find((x) => x.it.exId === target.id)?.t || {}).loc || 'gym');
    return { text: `${target.he}: ${r.title}. ${r.detail}`, topic: 'progression' };
  }
  // זמן קצר היום
  const mins = parseMinutes(q);
  if (mins && /(דק|שעה|זמן|אספיק|מספיק|רק)/.test(q)) {
    const tp = todayTemplate();
    if (!tp) return { text: 'היום אין אימון מתוכנן. אם רוצים להתאמן בכל זאת — אפשר לבחור אימון במסך ״היום״ ולקצר אותו.' };
    const t = tp.template; if (mins >= templateMinutes(t)) return { text: `האימון של היום (${t.name}) כבר נכנס בכ־${templateMinutes(t)} דקות, כך שאין צורך לקצר.` };
    const sh = shortenTemplate(t, mins, p, S.settings);
    return { text: `ב־${mins} דקות נשאיר את התנועות החשובות ונצמצם תרגילי השלמה. נשאר: ${sh.items.map((i) => `${EX[i.exId].he} (${i.sets} סטים)`).join(', ')}. ירד: ${sh.dropped.map((i) => EX[i.exId].he).join(', ') || 'שום תרגיל'}${t.cardioMin ? ' והאירובי' : ''}.`,
      topic: 'short', proposal: { type: 'shorten', minutes: mins, title: `אימון מקוצר ל־${mins} דקות היום`, lines: [`נשאר: ${sh.items.map((i) => EX[i.exId].he).join(', ')}`, `ירד: ${sh.dropped.map((i) => EX[i.exId].he).join(', ') || '—'}`, 'רק היום — התוכנית השבועית לא משתנה'] } };
  }
  // עייפות / הורדת עומס
  if (/(עייף|עייפה|מותש|הורדת עומס|דילואד|deload|להתאושש|שבוע קל)/.test(q)) {
    const fc = fatigueCheck();
    const data = fc.sessions ? fc.sessions.map((s) => `${fmtDate(s.date)}: עייפות ${s.fatigue ?? '—'}/5, ירידה ב־${s.declines} תרגילים`).join('; ') : 'אין עדיין מספיק אימונים';
    return { text: fc.suggest ? `לפי היומן: ${data}. יש ירידה חוזרת בביצועים לצד עייפות מדווחת, ולכן שבוע הורדת עומס יכול לעזור.` : `לפי היומן: ${data}. כרגע אין דפוס של ירידה חוזרת יחד עם עייפות. אם בכל זאת מרגישים צורך — אפשר לבחור שבוע קל.`,
      topic: 'deload', proposal: { type: 'deload', title: 'שבוע הורדת עומס', lines: ['נפח מופחת: חצי מהסטים, אותם משקלים', 'אחרי השבוע חוזרים לתוכנית עם אותם משקלים'] } };
  }
  if (/(פספסתי|לא הגעתי|דילגתי|החמצתי)/.test(q)) {
    const m = missedThisWeek(today()); const free = freeDaysForMove(today());
    if (!m.length) return { text: 'לא מצאתי אימון שפוספס השבוע.' };
    return { text: `פוספס: ${m.map((x) => `${x.template.name} (${fmtDate(x.date)})`).join(', ')}. ${free.length ? `ימים פנויים להזזה: ${free.map(fmtDate).join(', ')}.` : 'אין יום פנוי השבוע בלי להעמיס.'} לא מעמיסים שני אימונים מלאים על יום אחד.`,
      proposal: free.length ? { type: 'move', from: m[0].date, to: free[0], title: `להזיז את ${m[0].template.name} ל${fmtDate(free[0])}`, lines: [`${fmtDate(m[0].date)} ← ${fmtDate(free[0])}`, 'ימי המנוחה הקבועים נשארים פנויים'] } : null };
  }
  if (/(סיכום|השבוע|איך הלך|התקדמתי)/.test(q)) return { text: weeklySummaryText(weekStart(today())) };
  if (/(כמה סטים|נפח)/.test(q)) {
    const m = findMuscle(q); const v = planAt(today()).volume;
    const list = m ? [[m, v[m]]] : Object.entries(v).filter(([, x]) => x.direct > 0);
    return { text: list.map(([k, x]) => `${MUSCLES[k]}: ${x.direct} סטים ישירים ו־${x.indirect} עקיפים בשבוע (טווח פתיחה ${x.target[0]}–${x.target[1]})`).join('. ') + '.', topic: 'volume' };
  }
  if (/(כאב|כואב|פציעה|נפצעתי)/.test(q)) return { text: 'אם משהו כואב — עוצרים את התרגיל ולא ממשיכים דרך כאב. כשמסמנים ״כאב חדש״ בסט, ההמלצות לאותו תרגיל נעצרות. כאב חד, מחמיר או שנמשך כמה ימים — כדאי לבדוק אצל רופא או פיזיותרפיסט. אני לא יכול לאבחן.', topic: 'pain' };
  if (ex && /(לא אוהב|להחליף|תחליף|חלופה|במקום)/.test(q)) {
    const found = allPlanItems().find((x) => x.it.exId === ex.id);
    if (!found) return { text: `${ex.he} לא נמצא בתוכנית כרגע.` };
    const c = swapCandidates(found.it, p, equipmentFor(p, found.t.loc), found.t.items.map((i) => i.exId))[0];
    if (!c) return { text: 'לא מצאתי חלופה מתאימה עם הציוד והמגבלות שסימנת.' };
    return { text: `חלופה ל${ex.he}: ${c.he} — אותו תפקיד באימון (${ROLE_LABEL[found.it.role]}).`, proposal: { type: 'swapPlan', templateId: found.t.id, key: found.it.key, exId: c.id, title: `להחליף בתוכנית: ${ex.he} ← ${c.he}`, lines: [`אימונים שיושפעו: ${found.t.name}`, 'ההיסטוריה של כל תרגיל נשמרת בנפרד'] } };
  }
  if (/(מטרה|לחטב|חיטוב|מסה|כוח|לשמור)/.test(q) && /(לשנות|לעבור|להחליף|רוצה)/.test(q)) {
    const g = /חיטוב|לחטב/.test(q) ? 'cut' : /מסה/.test(q) ? 'mass' : /כוח/.test(q) ? 'strength' : /לשמור/.test(q) ? 'maintain' : null;
    if (g && g !== p.goal) return { text: `אפשר לעבור מ${GOALS[p.goal]} ל${GOALS[g]}. אציג מה ישתנה בשבוע הבא לפני האישור.`, proposal: { type: 'goal', goal: g, title: `שינוי מטרה ל${GOALS[g]}`, lines: [] } };
  }
  return null;
}

export function weeklySummaryText(ws) {
  const st = weekStats(ws); const plan = planAt(ws); const lines = [];
  lines.push(`תוכננו ${st.planned} אימונים, בוצעו ${st.done}${st.partial ? ` ועוד ${st.partial} חלקיים` : ''}${st.skipped ? `, ${st.skipped} דולגו` : ''}.`);
  const prog = [];
  for (const s of st.sessions) for (const it of s.exercises || []) {
    if (it.skipped) continue; const ex = exposures(it.exId); const i = ex.findIndex((e) => e.sessionId === s.id);
    if (i < 0 || !ex[i + 1]) continue;
    const a = ex[i].sets, b = ex[i + 1].sets; const sum = (x) => x.reduce((q, y) => q + (y.reps || y.seconds || 0), 0);
    const wa = Math.max(...a.map((y) => y.weight || 0)), wb = Math.max(...b.map((y) => y.weight || 0));
    if (wa > wb) prog.push(`${EX[it.exId].he}: משקל עלה`); else if (wa === wb && sum(a) > sum(b)) prog.push(`${EX[it.exId].he}: +${sum(a) - sum(b)} חזרות`);
  }
  lines.push(prog.length ? `התקדמות: ${[...new Set(prog)].join(', ')}.` : 'השבוע לא נרשמה התקדמות בתרגילים שחזרו — זה קורה, והמגמה לאורך כמה שבועות חשובה יותר.');
  const low = Object.entries(st.muscles).filter(([m, v]) => plan.volume[m] && plan.volume[m].direct > 0 && v.direct < plan.volume[m].direct * 0.6).map(([m]) => MUSCLES[m]);
  if (low.length) lines.push(`פחות מהמתוכנן: ${low.join(', ')}.`);
  if (st.cardio) lines.push(`אירובי: ${st.cardio} דקות.`);
  const fc = fatigueCheck();
  lines.push(fc.suggest ? 'לשבוע הבא: מוצע שבוע הורדת עומס, בגלל ירידה חוזרת בביצועים לצד עייפות.' : st.done + st.partial < st.planned ? 'לשבוע הבא: להמשיך באותה תוכנית; אם הלו״ז צפוף — אפשר להשתמש בגרסה המקוצרת במקום לדלג.' : 'לשבוע הבא: להמשיך לפי ההמלצות שאושרו לכל תרגיל.');
  return lines.join('\n');
}

// הקשר תמציתי למאמן המורחב (נשלח רק אם המשתמש הפעיל אותו)
export function coachContext() {
  const plan = planAt(today()); const p = S.profile;
  const recent = doneSessions().sort((a, b) => b.startedAt - a.startedAt).slice(0, 6).map((s) => ({ date: s.date, name: s.name, status: s.status, fatigue: s.fatigue, sets: setsOfSession(s.id).map((x) => ({ ex: EX[x.exId].he, type: x.type, w: x.weight, reps: x.reps, sec: x.seconds, assist: x.assist, rir: x.rir, fail: x.fail, tech: x.techBreak, pain: x.pain })) }));
  return { today: today(), profile: { goal: p.goal, goal2: p.goal2, experience: p.experience, days: plan.trainingDays.map((d) => DAYS_HE[d]), location: p.location, limits: p.limits, emphasis: p.emphasis },
    plan: Object.values(plan.templates).map((t) => ({ name: t.name, minutes: t.minutes, items: t.items.map((i) => `${EX[i.exId].he} ${i.sets}x${i.repMin}-${i.repMax}`) })), recent };
}
void addDays;
