// מנגנון ההתקדמות: התקדמות כפולה (חזרות ואז משקל), עם בלמים לכאב, כשל וטכניקה. כל המלצה מוסברת במספרים.
import { EX } from './exercises.js';
import { fmtW, e1rm } from './util.js';

const fmtReps = (sets, timed) => sets.map((s) => (timed ? s.seconds : s.reps)).join(', ');

export function modeWeight(sets, key = 'weight') {
  const c = {}; for (const s of sets) { const w = s[key] ?? 0; c[w] = (c[w] || 0) + 1; }
  return Number(Object.entries(c).sort((a, b) => b[1] - a[1] || b[0] - a[0])[0]?.[0] ?? 0);
}
const loadKey = (load) => (load === 'assisted' ? 'assist' : load === 'bodyweight' ? 'added' : 'weight');

export function nextLoad(load, cur, ctx) {
  const inc = ctx.increments || {};
  if (load === 'perHand' || load === 'singleDB') {
    const list = (ctx.dbWeights || []).filter((w) => w > cur + 0.01);
    return list.length ? Math.min(...list) : null;
  }
  if (load === 'barbell') return cur + (inc.barbell || 2.5);
  if (load === 'machine') return cur + (inc.machine || 5);
  if (load === 'cable') return cur + (inc.cable || 2.5);
  if (load === 'assisted') return Math.max(0, cur - (inc.assisted || 5));
  return null;
}
export function prevLoad(load, cur, ctx) {
  const inc = ctx.increments || {};
  if (load === 'perHand' || load === 'singleDB') { const l = (ctx.dbWeights || []).filter((w) => w < cur - 0.01); return l.length ? Math.max(...l) : null; }
  if (load === 'assisted') return cur + (inc.assisted || 5);
  const step = { barbell: inc.barbell || 2.5, machine: inc.machine || 5, cable: inc.cable || 2.5 }[load];
  return step ? Math.max(0, cur - Math.max(step, Math.round(cur * 0.1 / step) * step)) : null;
}

// history: חשיפות קודמות לתרגיל, מהחדשה לישנה: [{date, deload, sets:[סטי עבודה]}]
export function recommend(item, history, ctx) {
  const ex = EX[item.exId]; const load = ex.load; const units = ctx.units || 'kg';
  const timed = load === 'timed'; const unitWord = timed ? 'שניות' : 'חזרות';
  const W = (kg) => fmtW(kg, units) + (load === 'perHand' ? ' לכל יד' : '');
  const lk = loadKey(load);
  const hist = history.filter((h) => !h.deload && h.sets && h.sets.length);
  const base = { exId: item.exId, sources: ['helms2016', 'robinson2024', 'app_progression'] };
  if (!hist.length) {
    return { ...base, kind: 'first', title: 'פעם ראשונה בתרגיל',
      detail: timed ? `להתחיל ב־${item.repMin} שניות ולהחזיק בטכניקה טובה.` : `לבחור משקל שאיתו אפשר להשלים ${item.repMax} חזרות ולהרגיש שנשארו עוד 3–4 חזרות טובות. אם הסט הראשון קל מדי — להוסיף משקל בסט הבא. אין צורך לבדוק משקל מרבי.`,
      target: null, sources: ['app_first_weight', 'helms2016'] };
  }
  const last = hist[0]; const sets = last.sets;
  const val = (s) => (timed ? s.seconds || 0 : s.reps || 0);
  // 1) כאב חדש — עוצרים את ההמלצה לתרגיל
  if (sets.some((s) => s.pain) && !(ctx.painClearedAt && ctx.painClearedAt >= last.date)) {
    return { ...base, kind: 'pain', title: 'עצרנו את ההמלצה לתרגיל הזה',
      detail: 'באימון האחרון סימנת כאב חדש. לא נציע העלאת עומס עד שהכאב יחלוף. אם הכאב חד, מחמיר, נמשך יותר מכמה ימים או מלווה בנפיחות — כדאי לפנות לרופא או לפיזיותרפיסט. בינתיים אפשר לבחור חלופה שלא מעוררת כאב.',
      target: null, blocked: true, sources: ['app_pain'] };
  }
  const cur = modeWeight(sets, lk);
  const atCur = sets.filter((s) => (s[lk] ?? 0) === cur);
  const repsTxt = fmtReps(sets, timed);
  // 2) כשל או טכניקה שהתפרקה — לא מעלים, גם אם המספרים גבוהים
  const bad = sets.findIndex((s) => s.fail || s.techBreak);
  if (bad >= 0) {
    const why = sets[bad].fail ? 'הסתיים בכשל' : 'הטכניקה התפרקה';
    return { ...base, kind: 'hold', title: 'נשארים באותו עומס',
      detail: `באימון האחרון בוצעו ${repsTxt} ${unitWord}${load !== 'bodyweight' && !timed ? ` ב־${W(cur)}` : ''}, אבל סט ${bad + 1} ${why}. מאמץ גבוה לבדו לא מצדיק העלאה — בפעם הבאה המטרה היא אותן ${unitWord} בטכניקה נקייה ולעצור ${item.rirLo}–${item.rirHi} חזרות לפני כשל.`,
      target: { load: cur, reps: atCur.map(val) } };
  }
  const plannedEffort = (s) => s.rir == null || s.rir === 'unsure' || Number(s.rir) >= item.rirLo;
  const unsureAll = sets.every((s) => s.rir == null || s.rir === 'unsure');
  const top = (h) => { const w = modeWeight(h.sets, lk); const at = h.sets.filter((s) => (s[lk] ?? 0) === w); return w === cur && at.length >= item.sets && at.every((s) => val(s) >= item.repMax && plannedEffort(s) && !s.fail && !s.techBreak && !s.pain); };
  const need = Math.max(1, ctx.requiredSessions || 1);
  const recent = hist.slice(0, need);
  const allTop = recent.length >= need && recent.every(top);
  const unsureNote = unsureAll ? ' סימנת ״לא בטוח״ במאמץ, ולכן ההמלצה נשענת על החזרות ועל הטכניקה.' : '';
  if (allTop) {
    const sessTxt = need === 1 ? 'באימון האחרון' : need === 2 ? 'בשני האימונים האחרונים' : `ב־${need} האימונים האחרונים`;
    if (timed) return { ...base, kind: 'increase', title: 'להאריך את הזמן', detail: `${sessTxt} החזקת ${item.sets} סטים של ${item.repMax} שניות לפחות. בפעם הבאה: 5 שניות נוספות בכל סט, או גרסה קשה יותר.${unsureNote}`, target: { load: 0, reps: Array(item.sets).fill(item.repMax + 5) } };
    if (load === 'bodyweight' || load === 'band') return { ...base, kind: 'harder', title: 'הגיע הזמן להקשות', detail: `${sessTxt} השלמת את כל ${item.sets} הסטים בקצה הטווח (${item.repMax} חזרות). אפשר להוסיף משקל (משקולת או חגורה), לעבור לגרסה קשה יותר${load === 'band' ? ' או לגומייה חזקה יותר' : ''}, או להאט את הירידה ל־3 שניות.${unsureNote}`, target: { load: cur, reps: Array(item.sets).fill(item.repMax) } };
    const next = nextLoad(load, cur, ctx);
    if (load === 'assisted') {
      return { ...base, kind: 'increase', title: 'להפחית סיוע', detail: `${sessTxt} השלמת את כל ${item.sets} הסטים בקצה הטווח עם סיוע של ${fmtW(cur, units)}. פחות סיוע פירושו שאתה מרים יותר ממשקל הגוף — זו התקדמות. בפעם הבאה: סיוע של ${fmtW(next, units)}, והמטרה ${item.repMin} חזרות ומעלה.${unsureNote}`, target: { load: next, reps: Array(item.sets).fill(item.repMin) } };
    }
    if (next == null) {
      return { ...base, kind: 'maxed', title: 'אין משקל כבד יותר זמין', detail: `${sessTxt} השלמת את כל הסטים בקצה הטווח ב־${W(cur)}, וזה המשקל הכבד ביותר שסימנת כזמין. דרכים אחרות להתקדם: עוד ${unitWord} מעבר לטווח (עד ${item.repMax + 4}), סט נוסף, ירידה איטית של 3 שניות, או עצירה בתחתית.`, target: { load: cur, reps: Array(item.sets).fill(item.repMax + 2) } };
    }
    const jump = cur > 0 ? (next - cur) / cur : 0;
    const nextTxt = (load === 'perHand' || load === 'singleDB') ? `המשקולת הבאה שסימנת כזמינה היא ${W(next)}` : `המשקל הבא הוא ${W(next)} (תוספת של ${fmtW(next - cur, units)})`;
    if (jump > 0.1 && cur > 0) {
      const extended = atCur.every((s) => val(s) >= item.repMax + 2);
      if (!extended) return { ...base, kind: 'bigJump', title: 'הקפיצה הבאה גדולה — מתקדמים בחזרות', next,
        detail: `${sessTxt} השלמת את כל ${item.sets} הסטים בקצה הטווח (${item.repMax}) ב־${W(cur)}. ${nextTxt} — קפיצה של ${Math.round(jump * 100)}%. לכן בפעם הבאה כדאי להישאר ב־${W(cur)} ולנסות ${item.repMax + 2} חזרות בכל סט, או להוסיף סט. כשזה יקרה — נעבור ל־${W(next)} ונתחיל מ־${item.repMin} חזרות.${unsureNote}`,
        target: { load: cur, reps: Array(item.sets).fill(item.repMax + 2) }, alt: { load: next, reps: Array(item.sets).fill(item.repMin) } };
      return { ...base, kind: 'increase', title: 'עולים במשקל', next,
        detail: `השלמת ${item.repMax + 2} חזרות ומעלה בכל הסטים ב־${W(cur)}. ${nextTxt}. מתחילים בו מ־${item.repMin} חזרות ובונים חזרה לקצה הטווח.${unsureNote}`, target: { load: next, reps: Array(item.sets).fill(item.repMin) } };
    }
    return { ...base, kind: 'increase', title: 'עולים במשקל', next,
      detail: `${sessTxt} השלמת את כל ${item.sets} הסטים בקצה הטווח (${item.repMax} חזרות) בטכניקה טובה ובמאמץ המתוכנן. ${nextTxt}. המטרה בפעם הבאה: ${item.repMin} חזרות ומעלה בכל סט.${unsureNote}`,
      target: { load: next, reps: Array(item.sets).fill(item.repMin) } };
  }
  const vals = atCur.map(val);
  // כל הסטים בקצה הטווח, אבל המאמץ היה גבוה מהמתוכנן — נשארים באותו משקל
  const hardTop = atCur.length >= item.sets && atCur.every((s) => val(s) >= item.repMax) && atCur.some((s) => !plannedEffort(s));
  if (hardTop) {
    const minR = Math.min(...atCur.filter((s) => !plannedEffort(s)).map((s) => Number(s.rir)));
    return { ...base, kind: 'hold', title: 'נשארים באותו משקל — המאמץ היה גבוה מהמתוכנן',
      detail: `השלמת ${repsTxt} ${unitWord}${timed ? '' : ` ב־${W(cur)}`}, כלומר את קצה הטווח, אבל דיווחת שנשארו ${minR} חזרות טובות, והמתוכנן היה ${item.rirLo}–${item.rirHi}. בפעם הבאה: אותו משקל ואותן חזרות. כשזה ירגיש קל יותר — נעלה.`,
      target: { load: cur, reps: vals } };
  }
  const belowMin = atCur.filter((s) => val(s) < item.repMin).length;
  if (belowMin && atCur.length) {
    const prev = hist[1]; const prevBelow = prev && modeWeight(prev.sets, lk) === cur && prev.sets.some((s) => val(s) < item.repMin);
    if (prevBelow && !timed && load !== 'bodyweight') {
      const lower = prevLoad(load, cur, ctx);
      return { ...base, kind: 'reduce', title: 'כדאי להקל מעט', detail: `בשני האימונים האחרונים חלק מהסטים ב־${W(cur)} היו מתחת לטווח (${item.repMin}–${item.repMax}). ${lower != null ? `הצעה: ${load === 'assisted' ? 'סיוע של ' + fmtW(lower, units) : W(lower)} ` : 'הצעה: משקל מעט קל יותר '}כדי לעבוד שוב בתוך הטווח, ולבנות משם.`, target: { load: lower ?? cur, reps: Array(item.sets).fill(item.repMin) } };
    }
    return { ...base, kind: 'hold', title: 'אותו עומס, לנסות שוב', detail: `באימון האחרון בוצעו ${repsTxt} ${unitWord}${timed ? '' : ` ב־${W(cur)}`}. ${belowMin} מהסטים היו מתחת ל־${item.repMin}. בפעם הבאה המטרה היא ${item.repMin} לפחות בכל סט, באותו עומס.${unsureNote}`, target: { load: cur, reps: vals.map((v) => Math.max(v, item.repMin)) } };
  }
  // 3) בתוך הטווח — להוסיף חזרה בסט אחד באותו משקל
  const target = [...vals];
  while (target.length < item.sets) target.push(item.repMin);
  let idx = target.indexOf(Math.min(...target));
  if (target[idx] >= item.repMax) idx = -1;
  if (idx >= 0) target[idx] = Math.min(item.repMax, target[idx] + (timed ? 5 : 1));
  const oneTop = top(last) && need > 1;
  return { ...base, kind: 'addRep', title: oneTop ? 'עוד אימון אחד בקצה הטווח' : 'להוסיף חזרה באותו משקל',
    detail: oneTop
      ? `השלמת את כל ${item.sets} הסטים בקצה הטווח באימון האחרון. אם זה יחזור גם בפעם הבאה ב־${W(cur)} — נציע להעלות משקל.`
      : `באימון האחרון בוצעו ${repsTxt} ${unitWord}${timed ? '' : ` ב־${W(cur)}`} בטכניקה טובה. בפעם הבאה כדאי לנסות להוסיף ${timed ? '5 שניות' : 'חזרה'} בסט ${idx + 1} (${vals[idx] ?? item.repMin}→${target[idx]}) באותו ${timed ? 'זמן' : 'משקל'}.${unsureNote}`,
    target: { load: cur, reps: target } };
}

// ציון ביצוע לחשיפה: אומדן 1RM, סיוע (הפוך) או חזרות/זמן
export function perfScore(ex, sets) {
  const w = sets.filter((s) => s.type !== 'warmup');
  if (!w.length) return 0;
  if (ex.load === 'timed') return Math.max(...w.map((s) => s.seconds || 0));
  if (ex.load === 'assisted') return Math.max(...w.map((s) => (s.reps || 0) * 2 - (s.assist || 0)));
  if (ex.load === 'bodyweight' || ex.load === 'band') return Math.max(...w.map((s) => (s.reps || 0) + (s.added || 0)));
  return Math.max(...w.map((s) => e1rm(s.weight || 0, s.reps || 0)));
}

// זיהוי ירידה חוזרת בביצועים לצד עייפות מדווחת → הצעה לשבוע הורדת עומס
export function detectFatigue(sessions, exposuresByEx) {
  const done = sessions.filter((s) => (s.status === 'done' || s.status === 'partial') && !s.deload).sort((a, b) => b.startedAt - a.startedAt).slice(0, 2);
  if (done.length < 2) return { suggest: false };
  const tired = done.filter((s) => Number(s.fatigue) >= 4).length;
  const declines = [];
  for (const s of done) {
    let n = 0;
    for (const [exId, exps] of Object.entries(exposuresByEx)) {
      const i = exps.findIndex((e) => e.sessionId === s.id);
      if (i < 0 || !exps[i + 1]) continue;
      const a = perfScore(EX[exId], exps[i].sets), b = perfScore(EX[exId], exps[i + 1].sets);
      if (b > 0 && a < b * 0.97) { n++; declines.push({ sessionId: s.id, exId, from: b, to: a }); }
    }
    s._declines = n;
  }
  const bothDecline = done.every((s) => s._declines >= 2);
  return { suggest: bothDecline && tired >= 2, tired, declines, sessions: done.map((s) => ({ id: s.id, date: s.date, fatigue: s.fatigue, declines: s._declines })) };
}
