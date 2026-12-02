// מצב האפליקציה ופעולות עליו. כל שינוי נשמר מיד ב-IndexedDB ונכנס לתור הסנכרון.
import * as db from './db.js';
import { generatePlan, DEFAULT_SETTINGS, equipmentFor, dumbbellWeights, needsAdaptation, userLevel, volumeTarget } from './engine/plan.js';
import { recommend, detectFatigue } from './engine/progression.js';
import { EX, MUSCLES } from './engine/exercises.js';
import { iso, addDays, weekStart, weekday, uid, daysBetween, sum } from './engine/util.js';

export const S = {
  ready: false, profiles: [], profile: null, settings: structuredClone(DEFAULT_SETTINGS), overrides: {}, edits: {},
  dayOverrides: {}, targets: {}, painCleared: {}, deload: null, planStart: null, sessions: [], sets: [], body: [], draft: null,
  coachOn: false, equipProfiles: null, chats: [], restoreInfo: null, restPeriod: null, rotations: [],
};
const KV = ['profiles', 'settings', 'overrides', 'edits', 'dayOverrides', 'targets', 'painCleared', 'deload', 'planStart', 'draft', 'coachOn', 'restPeriod', 'rotations'];
export const today = () => (globalThis.__TODAY__ || iso());

export async function load() {
  for (const k of KV) { const v = await db.kvGet(k); if (v != null) S[k] = v; }
  S.settings = { ...structuredClone(DEFAULT_SETTINGS), ...S.settings, rest: { ...DEFAULT_SETTINGS.rest, ...(S.settings.rest || {}) }, increments: { ...DEFAULT_SETTINGS.increments, ...(S.settings.increments || {}) } };
  S.profile = S.profiles.length ? S.profiles[S.profiles.length - 1].profile : null;
  S.sessions = (await db.all('sessions')).filter((s) => !s._del);
  S.sets = (await db.all('sets')).filter((s) => !s._del);
  S.body = (await db.all('body')).filter((s) => !s._del);
  S.chats = (await db.all('chats')).filter((c) => !c._del).sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
  cache.clear(); S.ready = true;
}

// פתיחה: גיבוי מקומי → זיהוי המשתמש → טעינה ומיזוג עם החשבון → רק אז בחירת מסך.
// כשל זמני נזרק החוצה, כדי להציג ״נסה שוב״ בלי לכתוב שום נתוני ברירת מחדל.
export async function boot(onStage = () => {}) {
  onStage('local');
  await db.open();
  const backup = await db.backupLocal('לפני טעינה');
  onStage('user');
  const cloud = await db.connectCloud();
  let merge = null;
  if (cloud === 'ok') {
    onStage('account');
    const docs = await db.cloudPull();
    merge = await db.mergeCloud(docs);
    if (backup && merge.uploaded) await db.cloudBackup(backup.data).catch(() => {});
  } else {
    try { if (navigator.onLine) await db.pull(); } catch { /* אין שרת — נשארים עם מה שבמכשיר */ }
  }
  await load();
  await recoverProfile();
  S.restoreInfo = { cloud, merge, backupCount: backup ? backup.count : 0 };
  db.kick(100);
  return S.restoreInfo;
}
// אם יש היסטוריה אבל חסר פרופיל, ויש שאלון מלא שנשמר — משחזרים ממנו במקום לשלוח לשאלון מחדש
async function recoverProfile() {
  if (S.profiles.length) return;
  const d = S.draft && S.draft.profile;
  const complete = d && d.goal && d.experience && d.location && d.age;
  if (complete && (S.sessions.length || d)) {
    const first = S.sessions.map((x) => x.date).sort()[0] || today();
    S.profiles = [{ from: first < today() ? first : today(), profile: d, savedAt: Date.now(), recovered: true }];
    S.profile = d; await db.kvSet('profiles', S.profiles);
    if (!S.planStart) await setKV('planStart', first);
    S.draft = null; await db.kvSet('draft', null);
  }
}
export const hasHistory = () => S.sessions.some((x) => x.status === 'done' || x.status === 'partial' || x.status === 'active');
export function lastCompleted() { return [...doneSessions()].sort((a, b) => (b.endedAt || b.startedAt) - (a.endedAt || a.startedAt))[0] || null; }
export async function saveChat(conv) {
  conv.updatedAt = Date.now(); if (conv.messages.length > 80) conv.messages = conv.messages.slice(-80);
  S.chats = [conv, ...S.chats.filter((c) => c.id !== conv.id)];
  await db.save('chat', { ...conv, messages: conv.messages.map(({ streaming, ...m }) => m) });
}
export async function setKV(k, v) { S[k] = v; cache.clear(); await db.kvSet(k, v); }

// ---------- גרסאות פרופיל ותוכנית ----------
const cache = new Map();
export function profileAt(date) {
  let p = null; for (const v of S.profiles) if (v.from <= date) p = v.profile;
  return p || (S.profiles[0] && S.profiles[0].profile);
}
export function isAdaptation(date, prof) {
  const p = prof || profileAt(date); if (!p || !needsAdaptation(p)) return false;
  const d = daysBetween(weekStart(S.planStart || today()), date); return d >= 0 && d < 7;
}
export function planAt(date = today()) {
  const p = profileAt(date); if (!p) return null;
  const vi = S.profiles.findIndex((v) => v.profile === p); const ad = isAdaptation(date, p);
  const key = `${vi}:${ad}`;
  if (!cache.has(key)) cache.set(key, generatePlan(p, S.settings, { overrides: S.overrides, edits: S.edits, adaptation: ad }));
  return cache.get(key);
}
export function previewPlan(profile, date = today()) { return generatePlan(profile, S.settings, { overrides: S.overrides, edits: S.edits, adaptation: isAdaptation(date, profile) }); }
// שמירת פרופיל: מהיום, או מתחילת השבוע הבא (לשינוי מטרה). ההיסטוריה נשמרת.
export async function saveProfile(profile, from = today()) {
  const list = S.profiles.filter((v) => v.from < from);
  list.push({ from, profile, savedAt: Date.now() });
  await setKV('profiles', list); S.profile = profile;
  if (!S.planStart) await setKV('planStart', today());
}

export function eqFor(loc, prof = S.profile) { return equipmentFor(prof, loc); }
export function progCtx(exId, loc) {
  const p = S.profile; const st = S.settings;
  return { units: st.units, dbWeights: dumbbellWeights(p, loc || 'gym', st), increments: st.increments, requiredSessions: userLevel(p) === 1 ? 1 : st.progressionSessions, painClearedAt: S.painCleared[exId] || null };
}

// ---------- לוח שנה ----------
export function deloadOn(date) { const d = S.deload; return d && date >= d.start && date <= d.end ? d : null; }
export function plannedFor(date) {
  const ov = S.dayOverrides[date]; const plan = planAt(date); if (!plan) return null;
  const dl = deloadOn(date);
  if (ov && ov.type === 'moveIn' && restOn(date)) return { templateId: ov.templateId, template: plan.templates[ov.templateId] || Object.values(plan.templates)[0], status: 'restPlanned', rest: S.restPeriod };
  if (ov && ov.type === 'moveIn') return { templateId: ov.templateId, template: plan.templates[ov.templateId] || Object.values(plan.templates)[0], status: 'movedIn', from: ov.from, deload: dl };
  let tid = plan.schedule[weekday(date)];
  if (!tid) return null;
  // אחרי הפסקה: ממשיכים לפי סדר התוכנית מהאימון הבא שטרם בוצע (היסט קבוע בסדר האימונים)
  const rot = rotationAt(date);
  if (rot) { const seq = plan.trainingDays.map((wd) => plan.schedule[wd]); const i = plan.trainingDays.indexOf(weekday(date)); tid = seq[(i + rot.offset) % seq.length]; }
  if (restOn(date)) return { templateId: tid, template: plan.templates[tid], status: 'restPlanned', rest: S.restPeriod };
  if (dl && dl.mode === 'rest') return { templateId: tid, template: plan.templates[tid], status: 'deloadRest', deload: dl };
  if (ov && ov.type === 'skip') return { templateId: tid, template: plan.templates[tid], status: 'skipped' };
  if (ov && ov.type === 'movedOut') return { templateId: tid, template: plan.templates[tid], status: 'movedOut', to: ov.to };
  return { templateId: tid, template: plan.templates[tid], status: 'planned', deload: dl };
}
// ---------- הפסקה מאימונים ----------
export const restOn = (date) => { const r = S.restPeriod; return !!(r && date >= r.start && date <= r.end); };
export function rotationAt(date) { let r = null; for (const x of S.rotations || []) if (x.from <= date && (!r || x.from >= r.from)) r = x; return r && r.offset ? r : null; }
const baseId = (tid) => String(tid || '').replace(/_\d+$/, '');
export const lastWorkout = () => [...doneSessions()].sort((a, b) => (b.endedAt || b.startedAt) - (a.endedAt || a.startedAt))[0] || null;
// היום הראשון שמתחיל ממנו, ואיזה אימון יהיה בו: האימון הבא בסדר התוכנית שטרם בוצע
export function computeResume(fromDate, restStart = fromDate) {
  let d = fromDate;
  for (let i = 0; i < 21; i++) { const pl = planAt(d); if (pl && pl.schedule[weekday(d)] != null) break; d = addDays(d, 1); }
  const plan = planAt(d); const seq = plan.trainingDays.map((wd) => plan.schedule[wd]); const n = seq.length;
  const here = plan.trainingDays.indexOf(weekday(d));
  const last = [...doneSessions()].filter((x) => x.date <= fromDate).sort((a, b) => (b.endedAt || b.startedAt) - (a.endedAt || a.startedAt))[0];
  let next = null;
  if (last) { const i = seq.findIndex((id) => baseId(id) === baseId(last.templateId)); if (i >= 0) next = (i + 1) % n; }
  if (next == null) { // אין אימון קודם בתוכנית — האימון הראשון שנדחה בגלל ההפסקה
    for (let x = restStart; x < fromDate; x = addDays(x, 1)) { const pl = planAt(x); const t = pl.schedule[weekday(x)]; if (t != null && !sessionsOn(x).length) { const i = seq.findIndex((id) => baseId(id) === baseId(t)); if (i >= 0) { next = i; break; } } }
  }
  if (next == null) next = here;
  return { date: d, offset: (next - here + n) % n, templateId: seq[next], template: plan.templates[seq[next]] };
}
async function applyResume(fromDate, restStart) {
  const res = computeResume(fromDate, restStart);
  const rots = (S.rotations || []).filter((r) => r.from < restStart);
  rots.push({ from: res.date, offset: res.offset, at: Date.now() });
  await setKV('rotations', rots);
  return res;
}
export async function setRest({ start, end, reason = null, mode }) {
  const last = lastWorkout();
  await setKV('restPeriod', { start, end, reason, mode, lastSessionId: mode === 'afterLast' && last ? last.id : null, createdAt: Date.now() });
  return applyResume(addDays(end, 1), start);
}
export async function changeRestEnd(end) { const r = S.restPeriod; return setRest({ ...r, end }); }
export async function endRestEarly() {
  const r = S.restPeriod; const t = today(); const end = addDays(t, -1);
  if (end < r.start) await setKV('restPeriod', null); else await setKV('restPeriod', { ...r, end, endedEarly: true });
  return applyResume(t, r.start);
}
export const sessionsOn = (date) => S.sessions.filter((s) => s.date === date);
export const doneSessions = () => S.sessions.filter((s) => s.status === 'done' || s.status === 'partial');
export const activeSession = () => S.sessions.filter((s) => s.status === 'active').sort((a, b) => b.startedAt - a.startedAt)[0] || null;

// אימונים שפוספסו השבוע (עבר, מתוכנן, בלי אימון שבוצע)
export function missedThisWeek(date = today()) {
  const ws = weekStart(date); const out = [];
  for (let d = ws; d < date; d = addDays(d, 1)) {
    if (S.planStart && d < S.planStart) continue;
    const p = plannedFor(d); if (!p || !['planned', 'movedIn'].includes(p.status)) continue;
    if (!sessionsOn(d).length) out.push({ date: d, ...p });
  }
  return out;
}
// ימים פנויים להזזה: עד סוף השבוע, לא יום מנוחה קבוע, בלי אימון מתוכנן אחר — בלי להעמיס שני אימונים על יום אחד
export function freeDaysForMove(date = today()) {
  const end = addDays(weekStart(date), 6); const rest = (S.profile.restDays || []); const out = [];
  for (let d = date; d <= end; d = addDays(d, 1)) {
    if (rest.includes(weekday(d))) continue;
    const p = plannedFor(d); if (p && !['skipped', 'movedOut'].includes(p.status)) continue;
    if (sessionsOn(d).length) continue;
    out.push(d);
  }
  return out;
}
export async function skipDay(date) { await setKV('dayOverrides', { ...S.dayOverrides, [date]: { type: 'skip' } }); }
export async function moveDay(from, to) {
  const p = plannedFor(from);
  await setKV('dayOverrides', { ...S.dayOverrides, [from]: { type: 'movedOut', to }, [to]: { type: 'moveIn', templateId: p.templateId, from } });
}
export async function clearOverride(date) {
  const o = { ...S.dayOverrides }; const ov = o[date]; delete o[date];
  if (ov && ov.type === 'movedOut' && ov.to && o[ov.to] && o[ov.to].from === date) delete o[ov.to];
  if (ov && ov.type === 'moveIn' && ov.from && o[ov.from] && o[ov.from].to === date) delete o[ov.from];
  await setKV('dayOverrides', o);
}

// ---------- עריכת ימי אימון ----------
export const weekDates = (ws) => [0, 1, 2, 3, 4, 5, 6].map((i) => addDays(ws, i));
// מצב כל יום בשבוע: איזה אימון משובץ בו בפועל, והאם אפשר להעביר אליו/ממנו
export function weekBoard(ws = weekStart(today())) {
  const t = today(); const rest = (S.profile && S.profile.restDays) || [];
  return weekDates(ws).map((date) => {
    const p = plannedFor(date); const wd = weekday(date);
    const ses = sessionsOn(date).find((s) => s.status === 'done' || s.status === 'partial');
    const active = sessionsOn(date).some((s) => s.status === 'active');
    const tid = p && ['planned', 'movedIn'].includes(p.status) ? p.templateId : null;
    return { date, wd, p, tid, template: tid ? p.template : null, done: !!ses, active, past: date < t, rest: rest.includes(wd), skipped: p && p.status === 'skipped' };
  });
}
// ״רק השבוע״: מחשבים מחדש את השינויים החד-פעמיים של השבוע לפי השיבוץ בפועל
export async function rescheduleThisWeek(fromDate, toDate, swap) {
  const ws = weekStart(fromDate); const dates = weekDates(ws);
  const board = Object.fromEntries(weekBoard(ws).map((b) => [b.date, b]));
  const eff = Object.fromEntries(dates.map((d) => [d, board[d].tid]));
  const a = eff[fromDate]; const b = eff[toDate];
  eff[toDate] = a; eff[fromDate] = swap ? b : null;
  const base = (d) => planAt(d).schedule[weekday(d)] ?? null;
  const o = { ...S.dayOverrides };
  for (const d of dates) {
    if (board[d].skipped) continue;
    delete o[d];
    if (eff[d] === base(d)) continue;
    if (eff[d] == null) o[d] = { type: 'movedOut', to: dates.find((x) => eff[x] === base(d) && base(x) !== base(d)) || null };
    else o[d] = { type: 'moveIn', templateId: eff[d], from: dates.find((x) => base(x) === eff[d] && eff[x] !== eff[d]) || null };
  }
  await setKV('dayOverrides', o);
}
// ״מהשבוע הזה והלאה״: משנים את השיבוץ הקבוע בכל גרסאות הפרופיל מתחילת השבוע. ההיסטוריה לא נוגעת.
export async function rescheduleForever(fromDate, toDate, swap) {
  const ws = weekStart(fromDate); const fw = weekday(fromDate); const tw = weekday(toDate);
  const transform = (p) => {
    const plan = generatePlan(p, S.settings, { overrides: S.overrides, edits: S.edits });
    const map = Object.fromEntries(Object.entries(plan.schedule).map(([wd, id]) => [wd, plan.templates[id].base || id]));
    if (map[fw] == null) return p;
    const dur = { ...(p.durations || {}) }; const loc = { ...(p.dayLocation || {}) };
    const mins = (wd) => dur[wd] ?? p.defaultDuration;
    if (swap && map[tw] != null) {
      [map[fw], map[tw]] = [map[tw], map[fw]];
      const m1 = mins(fw), m2 = mins(tw); dur[fw] = m2; dur[tw] = m1;
      const l1 = loc[fw], l2 = loc[tw]; if (l2 != null) loc[fw] = l2; else delete loc[fw]; if (l1 != null) loc[tw] = l1; else delete loc[tw];
    } else {
      map[tw] = map[fw]; delete map[fw]; dur[tw] = mins(fw); if (loc[fw] != null) loc[tw] = loc[fw];
    }
    const avail = [...new Set([...(p.availableDays || []), tw])].sort((a, b) => a - b);
    return { ...p, scheduleMap: map, fixedDays: Object.keys(map).map(Number).sort((a, b) => a - b), durations: dur, dayLocation: loc, availableDays: avail };
  };
  await applyFromWeek(ws, transform);
}
// מחיל שינוי על הפרופיל מתחילת השבוע (כולל גרסאות עתידיות). ההיסטוריה לא נוגעת.
async function applyFromWeek(ws, transform) {
  const before = S.profiles.filter((v) => v.from < ws);
  const after = S.profiles.filter((v) => v.from >= ws).map((v) => ({ ...v, profile: transform(v.profile) }));
  if (!after.length || after[0].from !== ws) after.unshift({ from: ws, profile: transform(profileAt(ws)), savedAt: Date.now() });
  const list = [...before, ...after];
  // שינויים חד-פעמיים של השבוע בימים האלה כבר לא נחוצים
  const o = { ...S.dayOverrides };
  for (const d of weekDates(ws)) { const ov = o[d]; if (ov && ov.type !== 'skip') delete o[d]; }
  S.dayOverrides = o; await db.kvSet('dayOverrides', o);
  await setKV('profiles', list); S.profile = list[list.length - 1].profile;
}

// ---------- מספר אימונים בשבוע ----------
function spreadScore(days) {
  const d = [...days].sort((a, b) => a - b); const n = d.length; if (n < 2) return 0;
  const gaps = d.map((x, i) => (i === n - 1 ? d[0] + 7 - x : d[i + 1] - x));
  return Math.min(...gaps) * 10 - gaps.filter((g) => g === 1).length * 3 - Math.max(...gaps);
}
function bestSubset(pool, k, must) {
  let best = null, bestScore = -1e9; const rest = pool.filter((x) => !must.includes(x)); const need = k - must.length;
  if (need < 0) return null;
  const rec = (i, chosen) => {
    if (chosen.length === need) { const all = [...must, ...chosen]; const sc = spreadScore(all); if (sc > bestScore) { bestScore = sc; best = all; } return; }
    for (let j = i; j < rest.length; j++) { chosen.push(rest[j]); rec(j + 1, chosen); chosen.pop(); }
  };
  rec(0, []); return best && best.sort((a, b) => a - b);
}
// ימים שאי אפשר להוריד השבוע: אימון שכבר הושלם או התחיל
export function lockedWeekdays(ws = weekStart(today())) { return [...new Set(weekDates(ws).filter((d) => S.sessions.some((x) => x.date === d && ['done', 'partial', 'active'].includes(x.status))).map(weekday))]; }
export function suggestDays(n, current, rest, locked = []) {
  const base = [...new Set([...current, ...locked])].sort((a, b) => a - b);
  if (n >= base.length) { const free = [0, 1, 2, 3, 4, 5, 6].filter((d) => !rest.includes(d) && !base.includes(d)); return bestSubset([...base, ...free], n, base) || base; }
  return bestSubset(base, n, locked.filter((d) => base.includes(d))) || base.slice(0, n);
}
export function withDayCount(p, n, days) {
  const cur = generatePlan(p, S.settings, { overrides: S.overrides, edits: S.edits }).trainingDays;
  const dur = { ...(p.durations || {}) }; const loc = { ...(p.dayLocation || {}) };
  const mins = cur.map((wd) => dur[wd] ?? p.defaultDuration); const common = mins.sort((a, b) => mins.filter((x) => x === b).length - mins.filter((x) => x === a).length)[0] ?? p.defaultDuration;
  for (const wd of days) if (!cur.includes(wd)) { if (dur[wd] == null) dur[wd] = common; if (p.location === 'mixed' && loc[wd] == null) loc[wd] = loc[cur[0]] || 'gym'; }
  const np = { ...p, daysPerWeek: n, fixedDays: [...days].sort((a, b) => a - b), durations: dur, dayLocation: loc, availableDays: [...new Set([...(p.availableDays || []), ...days])].sort((a, b) => a - b) };
  delete np.scheduleMap; return np;
}
// שמירה מהשבוע הזה והלאה. אימונים שהושלמו נשארים בהיסטוריה ונספרים בשבוע.
export async function setWeeklyCount(n, days) {
  const ws = weekStart(today());
  await applyFromWeek(ws, (p) => withDayCount(p, n, days));
}

// ---------- היסטוריית תרגיל ----------
export function setsOfSession(id) { return S.sets.filter((s) => s.sessionId === id && !s._del).sort((a, b) => a.ts - b.ts); }
export function exposures(exId, excludeSession = null) {
  const out = [];
  for (const ses of [...doneSessions(), ...(excludeSession ? [] : [])].sort((a, b) => b.startedAt - a.startedAt)) {
    if (ses.id === excludeSession) continue;
    const ex = (ses.exercises || []).find((e) => e.exId === exId && !e.skipped);
    const sets = setsOfSession(ses.id).filter((s) => s.exId === exId);
    if (!sets.length) continue;
    out.push({ date: ses.date, sessionId: ses.id, deload: !!ses.deload, sets: sets.filter((s) => s.type !== 'warmup'), all: sets, item: ex });
  }
  return out;
}
export function exposuresByEx() { const m = {}; for (const s of S.sets) if (!m[s.exId]) m[s.exId] = exposures(s.exId); return m; }
export function recommendationFor(item, loc, excludeSession) {
  return recommend(item, exposures(item.exId, excludeSession), progCtx(item.exId, loc));
}
// יעד לתרגיל: המלצה שאושרה/נערכה, אחרת ההמלצה המחושבת
export function targetFor(item, loc, excludeSession) {
  const t = S.targets[item.exId];
  const last = exposures(item.exId, excludeSession)[0];
  if (t && (t.status === 'accepted' || t.status === 'edited') && (!last || t.at >= last.date)) return { ...t, source: 'accepted' };
  const r = recommendationFor(item, loc, excludeSession);
  if (r.kind === 'pain') return { blocked: true, rec: r };
  if (t && t.status === 'rejected' && last && t.at >= last.date) return last.sets.length ? { load: valueOf(EX[item.exId], last.sets[0]), reps: last.sets.map((s) => s.reps), source: 'last' } : null;
  return r.target ? { ...r.target, source: 'rec', rec: r } : null;
}
export function valueOf(ex, s) { return ex.load === 'assisted' ? s.assist : ex.load === 'bodyweight' ? s.added || 0 : ex.load === 'timed' ? s.added || 0 : s.weight; }

// ---------- אימון ----------
export async function startSession({ date = today(), templateId, items, loc, label, shortMinutes, changes }) {
  const plan = planAt(date); const t = plan.templates[templateId];
  const dl = deloadOn(date);
  let exs = (items || t.items).map((it) => ({ ...it }));
  if (dl && dl.mode === 'volume') exs = exs.map((e) => ({ ...e, sets: Math.max(1, Math.round(e.sets * 0.5)) }));
  if (dl && dl.mode === 'light') exs = exs.map((e) => ({ ...e, rirLo: 3, rirHi: 4 }));
  const ses = { id: uid('s_'), date, templateId, name: t.name + (label ? ` · ${label}` : ''), status: 'active', startedAt: Date.now(), loc: loc || t.loc,
    exercises: exs, focus: exs[0] && exs[0].key, cardioMin: shortMinutes ? 0 : t.cardioMin, shortMinutes: shortMinutes || null, changes: changes || null, deload: dl ? dl.mode : null };
  S.sessions.push(ses); await db.save('session', ses); return ses;
}
export async function updateSession(ses, patch) { Object.assign(ses, patch); await db.save('session', ses); }

const undoStack = [];
export const canUndo = () => undoStack.length > 0;
let lastAdd = { at: 0, sig: '' };
export async function addSet(ses, exKey, data) {
  const ex = ses.exercises.find((e) => e.key === exKey);
  const sig = `${ses.id}|${exKey}|${data.type}|${data.weight}|${data.reps}|${data.seconds}|${data.assist}|${data.added}`;
  if (sig === lastAdd.sig && Date.now() - lastAdd.at < 400) return null; // לחיצה כפולה: אותם ערכים בתוך 0.4 שנ׳
  lastAdd = { at: Date.now(), sig };
  const set = { id: uid('set_'), sessionId: ses.id, exKey, exId: ex.exId, ts: Date.now(), type: 'work', rir: null, fail: false, techBreak: false, pain: false, ...data };
  S.sets.push(set); await db.save('set', set);
  undoStack.push({ type: 'add', set }); return set;
}
export async function updateSet(set, patch, track = true) {
  const before = { ...set }; Object.assign(set, patch); await db.save('set', set);
  if (track) undoStack.push({ type: 'edit', set, before });
}
export async function deleteSet(set) {
  set._del = true; S.sets = S.sets.filter((s) => s !== set); await db.save('set', set);
  undoStack.push({ type: 'delete', set });
}
export async function undo() {
  const a = undoStack.pop(); if (!a) return null;
  if (a.type === 'add') { a.set._del = true; S.sets = S.sets.filter((s) => s !== a.set); await db.save('set', a.set); return 'הסט האחרון בוטל'; }
  if (a.type === 'delete') { delete a.set._del; S.sets.push(a.set); await db.save('set', a.set); return 'הסט שוחזר'; }
  if (a.type === 'edit') { Object.keys(a.set).forEach((k) => delete a.set[k]); Object.assign(a.set, a.before); await db.save('set', a.set); return 'התיקון בוטל'; }
  if (a.type === 'swap') { await updateSession(a.ses, { exercises: a.before }); return 'ההחלפה בוטלה'; }
  return null;
}
export function pushUndo(a) { undoStack.push(a); }
export async function finishSession(ses, { status, fatigue }) {
  const sets = setsOfSession(ses.id);
  const exercises = ses.exercises.map((e) => ({ ...e, skipped: !sets.some((s) => s.exKey === e.key && s.type !== 'warmup') }));
  await updateSession(ses, { status, fatigue: fatigue ?? null, endedAt: Date.now(), exercises });
}

// ---------- סיכומים ----------
export function weekStats(ws) {
  const we = addDays(ws, 6); let planned = 0, skipped = 0;
  let rested = 0;
  for (let d = ws; d <= we; d = addDays(d, 1)) { const p = plannedFor(d); if (p && p.status === 'restPlanned') { rested++; continue; } if (!p || p.status === 'deloadRest' || p.status === 'movedOut') continue; planned++; if (p.status === 'skipped') skipped++; }
  const ses = doneSessions().filter((s) => s.date >= ws && s.date <= we);
  const muscles = Object.fromEntries(Object.keys(MUSCLES).map((m) => [m, { direct: 0, indirect: 0 }]));
  let cardio = 0;
  for (const s of ses) {
    for (const st of setsOfSession(s.id)) { if (st.type === 'warmup') continue; const ex = EX[st.exId]; muscles[ex.primary].direct++; ex.secondary.forEach((m) => { muscles[m].indirect += 0.5; }); }
    if (s.cardioDone) cardio += Number(s.cardioDone) || 0;
  }
  return { ws, we, planned, skipped, rested, done: ses.filter((s) => s.status === 'done').length, partial: ses.filter((s) => s.status === 'partial').length, sessions: ses, muscles, cardio };
}
export function prs() {
  const out = {};
  for (const [exId, exps] of Object.entries(exposuresByEx())) {
    const ex = EX[exId]; let best = null; let est = null;
    for (const e of exps) for (const s of e.sets) {
      if (s.fail && false) continue;
      if (['bodyweight', 'band'].includes(ex.load)) { if (!best || s.reps > best.reps) best = { reps: s.reps, date: e.date }; continue; }
      if (ex.load === 'timed') { if (!best || s.seconds > best.seconds) best = { seconds: s.seconds, date: e.date }; continue; }
      if (ex.load === 'assisted') { if (!best || s.assist < best.assist || (s.assist === best.assist && s.reps > best.reps)) best = { assist: s.assist, reps: s.reps, date: e.date }; continue; }
      if (!best || s.weight > best.weight || (s.weight === best.weight && s.reps > best.reps)) best = { weight: s.weight, reps: s.reps, date: e.date };
      const v = s.weight * (1 + Math.min(s.reps, 15) / 30); if (s.reps <= 12 && (!est || v > est.v)) est = { v, date: e.date, from: `${s.weight}×${s.reps}` };
    }
    if (best) out[exId] = { best, est };
  }
  return out;
}
export function bodyWeekly() {
  const byW = {};
  for (const b of S.body) { const w = weekStart(b.id); (byW[w] = byW[w] || []).push(b.kg); }
  return Object.entries(byW).sort().map(([w, a]) => ({ week: w, avg: sum(a) / a.length, n: a.length }));
}
export async function addBody(date, kg) { const r = { id: date, kg }; S.body = S.body.filter((b) => b.id !== date).concat(r); await db.save('body', r); }
export function fatigueCheck() { return detectFatigue(S.sessions, exposuresByEx()); }
export function volumeTargetFor(m) { return volumeTarget(S.profile, m); }
export { db };
