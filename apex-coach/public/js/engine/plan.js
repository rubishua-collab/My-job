// מנוע התוכניות: פרופיל → חלוקה, ימים, תרגילים, סטים, זמן ונפח. פונקציות טהורות, ניתנות לבדיקה.
import { EX, EXERCISES, MUSCLES, ALL_EQUIPMENT, MACHINE_EQ, exAvailable } from './exercises.js';
import { DAYS_HE, sum } from './util.js';

export const GOALS = {
  cut: 'חיטוב ושימור שריר', mass: 'עלייה במסת שריר', strength: 'שיפור כוח',
  maintain: 'שמירה על הקיים', general: 'כושר כללי', return: 'חזרה אחרי הפסקה',
};
export const EXPERIENCE = { none: 'אין ניסיון', beginner: 'פחות מחצי שנה', intermediate: 'חצי שנה עד שנתיים', advanced: 'יותר משנתיים' };
const NUM = ['', 'אימון אחד', 'שני אימונים', 'שלושה אימונים', 'ארבעה אימונים', 'חמישה אימונים', 'שישה אימונים', 'שבעה אימונים'];

export const DEFAULT_SETTINGS = {
  units: 'kg', theme: 'auto', textSize: 1, timerSound: true, timerVibrate: true,
  rest: { main: 180, compound: 150, isolation: 90, beginnerCompound: 120, beginnerIsolation: 75 },
  restOverride: {}, transitionSec: 90, progressionSessions: 2,
  increments: { barbell: 2.5, machine: 5, cable: 2.5, assisted: 5, gymDumbbells: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 12, 14, 16, 18, 20, 22, 24, 26, 28, 30, 32, 34, 36, 38, 40, 42.5, 45, 47.5, 50] },
  reminders: { enabled: false, times: {} }, showRIR: null, hideBody: false,
};

export function userLevel(p) { return { none: 1, beginner: 1, intermediate: 2, advanced: 3 }[p.experience] || 1; }
// חזרה אחרי הפסקה: לפי מטרה מוצהרת או לפי מה שקרה בפועל בחודשים האחרונים
export function isReturning(p) { return p.goal === 'return' || (p.experience !== 'none' && ['3months', 'year', 'longer'].includes(p.lastWorkout)); }
export function needsAdaptation(p) { return userLevel(p) === 1 || isReturning(p); }

export function equipmentFor(profile, locKey) {
  if (locKey === 'gym') {
    const g = (profile.equipProfiles || {}).gym;
    return new Set(g && g.items && g.items.length ? g.items : ALL_EQUIPMENT);
  }
  const prof = (profile.equipProfiles || {})[locKey] || (profile.equipProfiles || {}).home || { items: [] };
  return new Set(prof.items || []);
}
export function dumbbellWeights(profile, locKey, settings) {
  if (locKey === 'gym') return settings.increments.gymDumbbells;
  const prof = (profile.equipProfiles || {})[locKey] || {};
  if (prof.dbWeights && prof.dbWeights.length) return [...prof.dbWeights].sort((a, b) => a - b);
  if (prof.dbMax) { const step = prof.dbStep || 2.5; const out = []; for (let w = step; w <= prof.dbMax + 1e-9; w += step) out.push(Math.round(w * 100) / 100); return out; }
  return [];
}

// ---------- משבצות לכל סוג אימון ----------
const T = {
  FB_A: { name: 'גוף מלא A', focus: 'full', slots: ['squat*', 'hpush*', 'hpull', 'hinge', 'lateral', 'biceps', 'triceps', 'calf', 'core'] },
  FB_B: { name: 'גוף מלא B', focus: 'full', slots: ['hinge*', 'incline*', 'vpull', 'lunge', 'rear', 'triceps', 'biceps', 'core', 'calf'] },
  FB_C: { name: 'גוף מלא C', focus: 'full', slots: ['squat*', 'vpush', 'hpull', 'glute', 'lateral', 'hamIso', 'core'] },
  U_A: { name: 'פלג גוף עליון A', focus: 'upper', slots: ['hpush*', 'hpull*', 'vpush', 'vpull', 'lateral', 'triceps', 'biceps', 'rear'] },
  L_A: { name: 'פלג גוף תחתון A', focus: 'lower', slots: ['squat*', 'hinge', 'lunge', 'hamIso', 'calf', 'core', 'quadIso'] },
  U_B: { name: 'פלג גוף עליון B', focus: 'upper', slots: ['vpull*', 'incline*', 'hpull', 'chestIso', 'lateral', 'biceps', 'triceps', 'rear'] },
  L_B: { name: 'פלג גוף תחתון B', focus: 'lower', slots: ['hinge*', 'squat', 'glute', 'quadIso', 'hamIso', 'calf', 'core'] },
  PUSH: { name: 'דחיקה', focus: 'upper', slots: ['hpush*', 'vpush', 'incline', 'lateral', 'chestIso', 'triceps'] },
  PULL: { name: 'משיכה', focus: 'upper', slots: ['vpull*', 'hpull', 'rear', 'biceps', 'hpull', 'core'] },
  LEGS: { name: 'רגליים', focus: 'lower', slots: ['squat*', 'hinge', 'lunge', 'hamIso', 'quadIso', 'calf', 'core'] },
};
const ROLE_FOR_MUSCLE = { chest: 'chestIso', back: 'hpull', shoulders: 'lateral', biceps: 'biceps', triceps: 'triceps', quads: 'quadIso', hamstrings: 'hamIso', glutes: 'glute', calves: 'calf', core: 'core' };
const UPPER_M = ['chest', 'back', 'shoulders', 'biceps', 'triceps'];
// חלופות כשהמשבצת לא ניתנת למילוי עם הציוד הקיים
const ROLE_FALLBACK = { incline: ['hpush'], hamIso: ['hinge', 'glute'], quadIso: ['lunge', 'squat'], chestIso: ['hpush'], vpull: ['hpull'], rear: ['hpull'], glute: ['hinge'], lunge: ['squat'], vpush: ['incline', 'hpush'] };
export const ROLE_LABEL = { squat: 'סקוואט / דחיקת רגליים', hinge: 'כיפוף ירכיים', lunge: 'רגל אחת', quadIso: 'בידוד ירך קדמית', hamIso: 'בידוד ירך אחורית', glute: 'ישבן', calf: 'תאומים', hpush: 'דחיקה אופקית', incline: 'דחיקה בשיפוע', vpush: 'דחיקה אנכית', hpull: 'משיכה אופקית', vpull: 'משיכה אנכית', chestIso: 'בידוד חזה', lateral: 'כתף צידית', rear: 'כתף אחורית', biceps: 'יד קדמית', triceps: 'יד אחורית', core: 'ליבה' };

export function chooseSplit(profile, daysCount, minStrengthMin) {
  const lvl = userLevel(profile);
  if (daysCount <= 3) return { split: 'fullbody', ids: ['FB_A', 'FB_B', 'FB_C'].slice(0, Math.max(1, daysCount)), why: daysCount === 1 ? 'אימון אחד בשבוע — כל הגוף בכל אימון כדי שכל שריר יעבוד.' : `ב־${daysCount} אימונים בשבוע אימון גוף מלא מאפשר לעבוד על כל שריר יותר מפעם אחת בשבוע.` };
  if (daysCount === 4) {
    if (minStrengthMin >= 35) return { split: 'upperlower', ids: ['U_A', 'L_A', 'U_B', 'L_B'], why: 'ארבעה אימונים בשבוע מתחלקים היטב לעליון ותחתון: כל שריר עובד פעמיים בשבוע וכל אימון קצר וממוקד.' };
    return { split: 'fullbody', ids: ['FB_A', 'FB_B', 'FB_A', 'FB_B'], why: 'האימונים קצרים, ולכן גוף מלא בכל אימון — כך כל שריר מקבל מספיק עבודה גם כשיש פחות תרגילים בכל פעם.' };
  }
  if (daysCount === 5) {
    if (minStrengthMin >= 40) return { split: 'ulf', ids: ['U_A', 'L_A', 'U_B', 'L_B', 'FB_C'], why: 'חמישה אימונים: עליון/תחתון פעמיים ועוד אימון גוף מלא קצר.' };
    return { split: 'fullbody', ids: ['FB_A', 'FB_B', 'FB_C', 'FB_A', 'FB_B'], why: 'חמישה אימונים קצרים של גוף מלא.' };
  }
  if (minStrengthMin >= 40 && lvl >= 2) return { split: 'ppl', ids: ['PUSH', 'PULL', 'LEGS', 'PUSH', 'PULL', 'LEGS'], why: 'שישה אימונים בשבוע: דחיקה, משיכה ורגליים פעמיים בשבוע.' };
  return { split: 'upperlower', ids: ['U_A', 'L_A', 'U_B', 'L_B', 'U_A', 'L_A'].slice(0, daysCount), why: 'אימוני עליון/תחתון לסירוגין.' };
}

// בחירת ימים מפוזרים מתוך הימים האפשריים, תוך כיבוד ימי מנוחה קבועים
export function pickDays(available, restDays, n) {
  const cand = available.filter((d) => !restDays.includes(d)).sort((a, b) => a - b);
  n = Math.min(n, cand.length);
  if (n <= 0) return [];
  let best = null, bestScore = -1e9;
  const rec = (start, chosen) => {
    if (chosen.length === n) {
      const gaps = chosen.map((d, i) => (i === n - 1 ? chosen[0] + 7 - d : chosen[i + 1] - d));
      const score = Math.min(...gaps) * 10 - gaps.filter((g) => g === 1).length * 3 - Math.max(...gaps);
      if (score > bestScore) { bestScore = score; best = [...chosen]; }
      return;
    }
    for (let i = start; i < cand.length; i++) { chosen.push(cand[i]); rec(i + 1, chosen); chosen.pop(); }
  };
  rec(0, []);
  return best;
}

export function restFor(ex, main, profile, settings) {
  if (settings.restOverride && settings.restOverride[ex.id]) return settings.restOverride[ex.id];
  const r = settings.rest; const beg = userLevel(profile) === 1;
  if (ex.load === 'timed') return 60;
  if (main && profile.goal === 'strength') return r.main;
  if (ex.kind === 'compound') return beg ? r.beginnerCompound : r.compound;
  return beg ? r.beginnerIsolation : r.isolation;
}

export function prescription(profile, ex, main, adaptation) {
  const lvl = userLevel(profile); const g = profile.goal; const comp = ex.kind === 'compound';
  let sets = 3, repMin = 8, repMax = 12, rir = [1, 3], warm = 0;
  if (ex.load === 'timed') return { sets: lvl === 1 ? 2 : 3, repMin: 20, repMax: 45, rirLo: 1, rirHi: 3, warmupSets: 0, timed: true };
  if (g === 'strength' && main) {
    [repMin, repMax] = lvl === 1 ? [6, 8] : lvl === 2 ? [4, 6] : [3, 5]; sets = lvl === 3 ? 4 : 3; rir = [2, 3]; warm = lvl === 1 ? 1 : 3;
  } else if (g === 'mass') {
    if (comp) { [repMin, repMax] = lvl === 1 ? [8, 12] : [6, 10]; sets = lvl === 3 ? 4 : 3; rir = [1, 3]; }
    else { [repMin, repMax] = [10, 15]; sets = 3; rir = lvl === 1 ? [1, 3] : [0, 2]; }
  } else if (g === 'cut') {
    if (comp) { [repMin, repMax] = lvl === 1 ? [8, 12] : [6, 10]; sets = 3; } else { [repMin, repMax] = [10, 15]; sets = lvl === 3 ? 3 : 2; }
    rir = [1, 3];
  } else if (g === 'maintain') {
    [repMin, repMax] = comp ? [6, 10] : [10, 15]; sets = 2; rir = [2, 3];
  } else { // כושר כללי / חזרה
    [repMin, repMax] = comp ? [8, 12] : [12, 15]; sets = lvl === 1 ? 2 : 3; rir = [2, 3];
  }
  if (lvl === 1 && !(g === 'strength' && main)) { if (comp) [repMin, repMax] = [8, 12]; else [repMin, repMax] = [12, 15]; rir = [2, 4]; }
  if (main && comp && lvl >= 2 && g !== 'strength') warm = 2;
  if (ex.load === 'bodyweight' && !comp) { repMin = 10; repMax = 20; }
  if (adaptation) { sets = Math.max(2, sets - 1); rir = [3, 4]; }
  return { sets, repMin, repMax, rirLo: rir[0], rirHi: rir[1], warmupSets: warm };
}

// משך פריט בתוכנית, בשניות: חימום + סטים + מנוחות + מעבר
export function itemSeconds(item, ex, transition) {
  const repsMid = (item.repMin + item.repMax) / 2;
  const setDur = ex.load === 'timed' ? repsMid + 10 : repsMid * (ex.kind === 'compound' ? 4 : 3.5) + 10;
  const warm = (item.warmupSets || 0) * (setDur * 0.7 + 60);
  return warm + item.sets * setDur + (item.sets - 1) * item.rest + transition;
}
export const WARMUP_SEC = 300;

export function scoreExercise(ex, role, profile, ctx) {
  const lvl = userLevel(profile);
  if (ex.level === 3 && lvl === 1) return -100;
  let s = 0;
  if (ex.roles[0] === role) s += 1;
  if ((profile.likes || []).includes(ex.id)) s += 6;
  if ((profile.known || []).includes(ex.id)) s += 1;
  s -= Math.max(0, ex.level - lvl) * 2;
  if (lvl === 1 && ex.tags.includes('easy')) s += 1.5;
  const machine = ex.equip.some((q) => MACHINE_EQ.includes(q));
  if (profile.machinePref === 'machines') s += machine ? 2.5 : 0;
  if (profile.machinePref === 'free') s += machine ? -2.5 : 1;
  if (ctx.main && profile.goal === 'strength' && lvl >= 2 && ex.tags.includes('strengthMain')) s += 5;
  if (ctx.main && ex.kind === 'compound') s += 1;
  if (ex.load === 'band' && ctx.eq.has('dumbbells')) s -= 1.5; // גומייה רק כשאין חלופה טובה יותר
  if (ex.load === 'bodyweight' && ex.kind === 'compound' && ctx.eq.has('dumbbells') && ['squat', 'hpush'].includes(role)) s -= 1;
  if (ex.load === 'timed') s -= 0.5;
  return s;
}
export function candidatesFor(role, profile, eq, exclude = new Set(), main = false) {
  return EXERCISES.filter((ex) => ex.roles.includes(role) && exAvailable(ex, eq)
    && !(profile.dislikes || []).includes(ex.id) && !ex.contra.some((c) => (profile.limits || []).includes(c)) && !exclude.has(ex.id))
    .map((ex) => ({ ex, score: scoreExercise(ex, role, profile, { main, eq }) }))
    .filter((c) => c.score > -50).sort((a, b) => b.score - a.score);
}
function pickExercise(role, profile, eq, used, variantAvoid, main) {
  let roles = [role, ...(ROLE_FALLBACK[role] || [])];
  for (const r of roles) {
    const c = candidatesFor(r, profile, eq, used, main);
    if (!c.length) continue;
    // באימון B מעדיפים גרסה אחרת לגיוון — אלא אם המתאמן מתחיל (קל יותר ללמוד מעט תרגילים)
    const alt = variantAvoid && userLevel(profile) > 1 ? c.find((x) => !variantAvoid.has(x.ex.id) && x.score >= c[0].score - 2) : null;
    return { ex: (alt || c[0]).ex, role: r };
  }
  return null;
}

// בניית אימון אחד עם תקציב זמן
export function buildTemplate(tid, profile, settings, opt) {
  const def = T[tid]; const eq = opt.eq; const adaptation = opt.adaptation;
  const transition = opt.loc === 'home' ? Math.min(45, settings.transitionSec) : settings.transitionSec;
  const totalMin = opt.minutes; const cardioMin = opt.cardioMin || 0;
  const budget = totalMin * 60 - WARMUP_SEC - cardioMin * 60;
  const emphasis = opt.withEmphasis === false ? [] : (profile.emphasis || []);
  let slots = def.slots.map((s, i) => ({ role: s.replace('*', ''), main: s.endsWith('*'), prio: i }));
  // שריר בדגש: מוקדם יותר בסדר העדיפויות, ואם אין לו משבצת — מוסיפים אחת
  for (const m of emphasis) {
    const role = ROLE_FOR_MUSCLE[m]; if (!role) continue;
    const fits = def.focus === 'full' || (def.focus === 'upper') === UPPER_M.includes(m);
    if (!fits) continue;
    let s = slots.find((x) => x.role === role && !x.main);
    if (!s) { s = { role, main: false }; slots.push(s); }
    s.emph = true; s.prio = 1.5;
  }
  slots.sort((a, b) => a.prio - b.prio);
  const used = new Set(); const items = []; const removed = []; let total = 0;
  const TID = opt.id || tid; const overrides = (opt.overrides || {})[TID] || {}; const edits = (opt.edits || {})[TID] || {};
  // שלב 1: בחירת תרגיל ומרשם לכל משבצת (בסדר העדיפויות)
  const cand = [];
  slots.forEach((s, idx) => {
    const key = `${TID}:${s.role}:${idx}`;
    let pick = null;
    const ov = overrides[key];
    if (ov && EX[ov] && exAvailable(EX[ov], eq)) pick = { ex: EX[ov], role: s.role };
    if (!pick) pick = pickExercise(s.role, profile, eq, used, opt.variantAvoid, s.main);
    if (!pick) { removed.push({ role: s.role, why: 'אין תרגיל מתאים לציוד או למגבלות שסומנו' }); return; }
    const ex = pick.ex; used.add(ex.id);
    const pr = prescription(profile, ex, s.main, adaptation);
    if (s.emph) pr.sets = Math.min(5, pr.sets + 1);
    const ed = edits[key] || {};
    cand.push({ key, role: s.role, main: s.main, emph: !!s.emph, exId: ex.id, ...pr, rest: restFor(ex, s.main, profile, settings), ...ed, wantSets: ed.sets || pr.sets });
  });
  // שלב 2: קודם כמה שיותר תנועות חשובות במינימום סטים, ואז מוסיפים סטים לפי סדר העדיפויות
  const maxEx = userLevel(profile) === 1 ? 5 : 8;
  const secOf = (it) => itemSeconds(it, EX[it.exId], transition);
  for (const it of cand) {
    const minSets = it.edited || (opt.edits && (opt.edits[TID] || {})[it.key] && opt.edits[TID][it.key].sets) ? it.wantSets : Math.min(it.wantSets, it.main || it.emph ? 3 : 2);
    const trial = { ...it, sets: minSets };
    if (items.length < maxEx && (total + secOf(trial) <= budget || items.length < 2)) { items.push(trial); total += secOf(trial); }
    else removed.push({ role: it.role, exId: it.exId, why: items.length >= maxEx ? 'מספיק תרגילים לאימון אחד' : 'אין מספיק זמן באימון', sets: it.wantSets });
  }
  let grew = true;
  while (grew) {
    grew = false;
    for (const it of items) {
      if (it.sets >= it.wantSets) continue;
      const before = secOf(it); it.sets++; const after = secOf(it);
      if (total - before + after <= budget) { total += after - before; grew = true; } else it.sets--;
    }
  }
  for (const it of items) { if (it.sets < it.wantSets) it.reducedFrom = it.wantSets; delete it.wantSets; }
  const estSec = WARMUP_SEC + total + cardioMin * 60;
  return { id: tid, name: def.name, focus: def.focus, loc: opt.loc, minutes: totalMin, cardioMin, items, removed, estSec, adaptation };
}

export function weeklyVolume(templates, scheduleIds) {
  const v = Object.fromEntries(Object.keys(MUSCLES).map((m) => [m, { direct: 0, indirect: 0 }]));
  for (const id of scheduleIds) {
    const t = templates[id]; if (!t) continue;
    for (const it of t.items) {
      const ex = EX[it.exId]; v[ex.primary].direct += it.sets;
      for (const m of ex.secondary) v[m].indirect += it.sets * 0.5;
    }
  }
  return v;
}
export function volumeTarget(profile, muscle) {
  const lvl = userLevel(profile); const g = profile.goal;
  let r = g === 'mass' ? [[6, 10], [10, 16], [12, 20]][lvl - 1] : g === 'cut' ? [6, 12] : g === 'maintain' ? [4, 8] : g === 'strength' ? [6, 12] : [4, 10];
  if ((profile.emphasis || []).includes(muscle)) r = [r[0] + 2, r[1] + 4];
  return r;
}

export function generatePlan(profile, settings = DEFAULT_SETTINGS, opt = {}) {
  const daysCount = Number(profile.daysPerWeek) || 2;
  const candDays = profile.availableDays && profile.availableDays.length ? profile.availableDays : [0, 1, 2, 3, 4, 5, 6];
  const minutesOf = (wd) => Number((profile.durations || {})[wd]) || Number(profile.defaultDuration) || 45;
  const cardioOf = (wd) => (profile.cardioIncluded ? Math.min(Number(profile.cardioMin) || 0, minutesOf(wd) - 15) : 0);
  const splitFor = (days) => chooseSplit(profile, days.length, Math.min(...days.map((wd) => minutesOf(wd) - cardioOf(wd))));
  let trainingDays = pickDays(candDays, profile.restDays || [], daysCount);
  // ימים שנבחרו ידנית (״מספר אימונים בשבוע״) — גוברים על הבחירה האוטומטית, אם הם תקפים
  const fixed = (profile.fixedDays || []).map(Number);
  if (fixed.length === daysCount && !fixed.some((wd) => (profile.restDays || []).includes(wd)) && new Set(fixed).size === fixed.length) trainingDays = [...fixed].sort((a, b) => a - b);
  let sp = splitFor(trainingDays);
  // שיבוץ קבוע שנבחר ידנית (״מהשבוע הזה והלאה״): יום → סוג אימון. תקף רק אם הוא מתאים לחלוקה ולימי המנוחה
  let baseIds = null;
  const map = profile.scheduleMap;
  if (map && Object.keys(map).length) {
    const wds = Object.keys(map).map(Number).sort((a, b) => a - b);
    const ids = wds.map((wd) => map[wd]);
    const sp2 = wds.length === trainingDays.length && !wds.some((wd) => (profile.restDays || []).includes(wd)) ? splitFor(wds) : null;
    if (sp2 && ids.every((id) => sp2.ids.includes(id))) { trainingDays = wds; sp = sp2; baseIds = ids; }
  }
  const adaptation = !!opt.adaptation;
  const locOf = (wd) => (profile.location === 'mixed' ? ((profile.dayLocation || {})[wd] || 'gym') : (profile.location || 'gym'));
  const templates = {}; const schedule = {};
  const seenA = new Set();
  trainingDays.forEach((wd, i) => {
    const base = baseIds ? baseIds[i] : sp.ids[i % sp.ids.length];
    // אותו סוג אימון בימים עם תנאים שונים (זמן/מקום) מקבל גרסה משלו
    const loc = locOf(wd); const minutes = minutesOf(wd); const cardioMin = cardioOf(wd);
    let id = base; let n = 2;
    while (templates[id] && (templates[id].loc !== loc || templates[id].minutes !== minutes || templates[id].cardioMin !== cardioMin)) id = `${base}_${n++}`;
    if (!templates[id]) {
      const variantAvoid = base.endsWith('_B') || base === 'FB_B' ? seenA : null;
      const t = buildTemplate(base, profile, settings, { id, eq: equipmentFor(profile, loc), loc, minutes, cardioMin, adaptation, overrides: opt.overrides, edits: opt.edits, variantAvoid });
      t.id = id; t.base = base;
      if (id !== base) t.name += ` (${DAYS_HE[wd]})`;
      if (!variantAvoid) t.items.forEach((it) => seenA.add(it.exId));
      if (profile.emphasis && profile.emphasis.length) {
        const plain = buildTemplate(base, profile, settings, { id, eq: equipmentFor(profile, loc), loc, minutes, cardioMin, adaptation, variantAvoid, withEmphasis: false });
        t.emphasisCost = emphasisDiff(plain, t);
      }
      templates[id] = t;
    }
    schedule[wd] = id;
  });
  const vol = weeklyVolume(templates, Object.values(schedule));
  const volume = Object.fromEntries(Object.entries(vol).map(([m, v]) => [m, { ...v, target: volumeTarget(profile, m) }]));
  const plan = { version: 1, goal: profile.goal, custom: !!baseIds, split: sp.split, splitWhy: sp.why, trainingDays, schedule, templates, volume, adaptation, generatedAt: Date.now() };
  plan.explanation = explainPlan(profile, plan);
  return plan;
}

function emphasisDiff(plain, withE) {
  const out = [];
  for (const it of plain.items) {
    const w = withE.items.find((x) => x.exId === it.exId);
    if (!w) out.push(`הוסר ${EX[it.exId].he}`);
    else if (w.sets < it.sets) out.push(`${EX[it.exId].he}: ${it.sets}→${w.sets} סטים`);
  }
  const added = withE.items.filter((x) => x.emph).map((x) => `${EX[x.exId].he} (${x.sets} סטים)`);
  return { added, from: out, extraSec: Math.max(0, withE.estSec - plain.estSec) };
}

export function equipPhrase(profile) {
  const h = (profile.equipProfiles || {}).home;
  if (!h || !h.items) return '';
  if (h.items.includes('dumbbells')) {
    if (h.adjustable) return `ויש לך משקולות מתכווננות${h.dbMax ? ` עד ${h.dbMax} ק״ג` : ''}`;
    return `ויש לך משקולות יד${h.dbMax || (h.dbWeights && h.dbWeights.length) ? ` עד ${h.dbMax || Math.max(...h.dbWeights)} ק״ג` : ''}`;
  }
  if (h.items.includes('bands')) return 'ויש לך גומיות התנגדות';
  return h.items.length ? '' : 'בלי ציוד';
}

export function explainPlan(profile, plan) {
  const days = plan.trainingDays.map((d) => DAYS_HE[d]);
  const mins = [...new Set(plan.trainingDays.map((d) => plan.templates[plan.schedule[d]].minutes))];
  const locs = [...new Set(plan.trainingDays.map((d) => plan.templates[plan.schedule[d]].loc))];
  const where = locs.length > 1 ? 'בבית ובחדר כושר' : locs[0] === 'home' ? 'בבית' : 'בחדר כושר';
  const n = plan.trainingDays.length;
  const minTxt = mins.length === 1 ? `של ${mins[0]} דקות` : `של ${mins.join('/')} דקות`;
  const eqTxt = locs.includes('home') ? equipPhrase(profile) : '';
  const lines = [];
  const allFull = plan.split === 'fullbody';
  lines.push(`בחרת ${NUM[n]} בשבוע ${minTxt} ${where}${eqTxt ? ' ' + eqTxt : ''} (ימי ${days.join(', ')}). לכן ${allFull ? (n === 1 ? 'האימון עובד' : n === 2 ? 'שני האימונים עובדים' : 'כל האימונים עובדים') + ' על כל הגוף' : 'בחרנו חלוקה של ' + splitLabel(plan.split) + ' — ' + plan.splitWhy.replace(/\.$/, '')}${locs.includes('home') ? ' ומשתמשים רק בציוד שסימנת' : ''}.`);
  if ((profile.restDays || []).length) lines.push(`ימי המנוחה הקבועים (${profile.restDays.map((d) => DAYS_HE[d]).join(', ')}) נשארו פנויים.`);
  const g = profile.goal;
  if (g === 'cut') lines.push('המטרה היא חיטוב, ולכן אימוני הכוח נשארים במרכז כדי לשמור על השריר. נעקוב אחרי היכולת לשמור על הביצועים.');
  if (g === 'mass') lines.push('המטרה היא מסת שריר, ולכן חישבנו נפח שבועי לכל קבוצת שרירים. אפשר לראות את הסטים הישירים והעקיפים בלשונית ״התוכנית״.');
  if (g === 'strength') lines.push('המטרה היא כוח, ולכן התרגילים המרכזיים נמצאים בתחילת האימון, עם מנוחות ארוכות יותר וסטים של חימום.');
  if (g === 'maintain') lines.push('המטרה היא שמירה על הקיים, ולכן הנפח מתון והדגש הוא על התמדה.');
  if (g === 'general' || g === 'return') lines.push('המטרה היא כושר כללי, ולכן התוכנית מאוזנת ומתחילה בעומס נוח.');
  if (plan.adaptation) lines.push('השבוע הראשון הוא שבוע הסתגלות: פחות סטים ומאמץ נוח, כדי ללמוד את התנועות. אין צורך לבדוק משקל מרבי.');
  const short = plan.trainingDays.map((d) => plan.templates[plan.schedule[d]]).filter((t) => t.estSec < t.minutes * 60 * 0.75);
  if (short.length) lines.push(`חלק מהאימונים קצרים מהזמן שבחרת (כ־${Math.round(short[0].estSec / 60)} מתוך ${short[0].minutes} דקות)${plan.adaptation ? ' — בשבוע ההסתגלות מספיק פחות, ומהשבוע השני נוספים סטים' : userLevel(profile) === 1 ? ' — בהתחלה עדיף מעט תרגילים שלומדים היטב' : ''}. אפשר להשתמש בזמן הנותר לאירובי או לסיים מוקדם.`);
  if (profile.cardioIncluded && profile.cardioMin) lines.push(`האירובי (${profile.cardioMin} דקות) נכלל בתוך זמן האימון, ולכן נשארו ${Math.min(...plan.trainingDays.map((d) => plan.templates[plan.schedule[d]].minutes)) - profile.cardioMin} דקות לכוח בכל אימון.`);
  else if (g === 'cut' && profile.cardioType && profile.cardioType !== 'none') lines.push('האירובי לא נכלל בזמן האימון. אפשר להוסיף אותו בימים אחרים לפי ההעדפה שלך.');
  if ((profile.limits || []).length) lines.push('לא שילבנו תרגילים שמתנגשים עם מגבלות התנועה שסימנת.');
  if ((profile.emphasis || []).length) lines.push(`שרירים בדגש: ${profile.emphasis.map((m) => MUSCLES[m]).join(', ')} — קיבלו עדיפות וסט נוסף.`);
  return lines;
}

// גרסה מקוצרת של אותו אימון: מה נשאר ומה יורד
export function shortenTemplate(t, minutes, profile, settings) {
  const transition = t.loc === 'home' ? 45 : settings.transitionSec;
  const warm = minutes >= 20 ? 180 : 120;
  let budget = minutes * 60 - warm;
  const keep = []; const dropped = []; let total = 0;
  const ordered = [...t.items].sort((a, b) => (b.main - a.main) || ((EX[b.exId].kind === 'compound') - (EX[a.exId].kind === 'compound')));
  for (const it of ordered) {
    let item = { ...it }; let sec = itemSeconds(item, EX[it.exId], transition);
    if (total + sec > budget && item.sets > 2) { item = { ...item, sets: 2, reducedFrom: it.sets }; sec = itemSeconds(item, EX[it.exId], transition); }
    if (total + sec <= budget || keep.length === 0) { keep.push(item); total += sec; } else dropped.push(it);
  }
  const order = t.items.map((x) => x.key);
  keep.sort((a, b) => order.indexOf(a.key) - order.indexOf(b.key));
  return { items: keep, dropped, cardioDropped: t.cardioMin > 0, estSec: warm + total };
}

// התאמת אימון לציוד אחר (מקום אחר היום)
export function adaptToEquipment(items, profile, eq) {
  const used = new Set(); const changes = [];
  const out = items.map((it) => {
    const ex = EX[it.exId];
    if (exAvailable(ex, eq) && !used.has(ex.id)) { used.add(ex.id); return it; }
    const c = candidatesFor(it.role, profile, eq, used, it.main)[0] || (ROLE_FALLBACK[it.role] || []).map((r) => candidatesFor(r, profile, eq, used, it.main)[0]).find(Boolean);
    if (!c) { changes.push({ from: ex.id, to: null }); return null; }
    used.add(c.ex.id); changes.push({ from: ex.id, to: c.ex.id });
    const pr = prescription(profile, c.ex, it.main, false);
    return { ...it, exId: c.ex.id, repMin: pr.repMin, repMax: pr.repMax };
  }).filter(Boolean);
  return { items: out, changes };
}

export function swapCandidates(item, profile, eq, exclude = []) {
  const list = [];
  const seen = new Set([item.exId, ...exclude]);
  for (const r of [item.role, ...(ROLE_FALLBACK[item.role] || [])]) {
    for (const c of candidatesFor(r, profile, eq, seen, item.main)) { seen.add(c.ex.id); list.push(c.ex); }
  }
  return list;
}

// השוואה בין שתי תוכניות — להצגה לפני אישור
export function diffPlans(a, b) {
  const out = [];
  if (a && a.goal !== b.goal) out.push(`מטרה: ${GOALS[a.goal]} ← ${GOALS[b.goal]}`);
  const daysA = (a && a.trainingDays) || []; const daysB = b.trainingDays;
  if (daysA.join() !== daysB.join()) out.push(`ימי אימון: ${daysA.map((d) => DAYS_HE[d]).join(', ') || '—'} ← ${daysB.map((d) => DAYS_HE[d]).join(', ')}`);
  if (a && a.split !== b.split) out.push(`חלוקה: ${splitLabel(a.split)} ← ${splitLabel(b.split)}`);
  for (const wd of daysB) {
    const tb = b.templates[b.schedule[wd]]; const ta = a && a.schedule[wd] != null ? a.templates[a.schedule[wd]] : null;
    const exB = tb.items.map((i) => i.exId); const exA = ta ? ta.items.map((i) => i.exId) : [];
    const add = exB.filter((x) => !exA.includes(x)); const rem = exA.filter((x) => !exB.includes(x));
    const setCh = tb.items.filter((i) => { const o = ta && ta.items.find((x) => x.exId === i.exId); return o && (o.sets !== i.sets || o.repMin !== i.repMin || o.repMax !== i.repMax); });
    const parts = [];
    if (add.length) parts.push('נוסף: ' + add.map((x) => EX[x].he).join(', '));
    if (rem.length) parts.push('ירד: ' + rem.map((x) => EX[x].he).join(', '));
    if (setCh.length) parts.push('שינוי סטים/חזרות: ' + setCh.map((i) => { const o = ta.items.find((x) => x.exId === i.exId); return `${EX[i.exId].he} ${o.sets}×${o.repMin}–${o.repMax} ← ${i.sets}×${i.repMin}–${i.repMax}`; }).join('; '));
    if (ta && ta.minutes !== tb.minutes) parts.push(`זמן זמין: ${ta.minutes} ← ${tb.minutes} דק׳`);
    if (ta && Math.round(ta.estSec / 60) !== Math.round(tb.estSec / 60)) parts.push(`משך משוער: ${Math.round(ta.estSec / 60)} ← ${Math.round(tb.estSec / 60)} דק׳`);
    if (parts.length) out.push(`${DAYS_HE[wd]} (${tb.name}): ${parts.join(' · ')}`);
  }
  return out;
}
export function splitLabel(s) { return { fullbody: 'גוף מלא', upperlower: 'עליון / תחתון', ulf: 'עליון / תחתון + גוף מלא', ppl: 'דחיקה / משיכה / רגליים' }[s] || s; }
export function templateMinutes(t) { return Math.round(t.estSec / 60); }
export { T as TEMPLATE_DEFS, sum };
