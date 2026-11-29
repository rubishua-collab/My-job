// מצב האפליקציה ופעולות עליו. כל שינוי נשמר מיד ב-IndexedDB ונכנס לתור הסנכרון.
import * as db from './db.js';
import { generatePlan, DEFAULT_SETTINGS, equipmentFor, dumbbellWeights, needsAdaptation, userLevel, volumeTarget } from './engine/plan.js';
import { recommend, detectFatigue } from './engine/progression.js';
import { EX, MUSCLES } from './engine/exercises.js';
import { iso, addDays, weekStart, weekday, uid, daysBetween, sum } from './engine/util.js';

export const S = {
  ready: false, profiles: [], profile: null, settings: structuredClone(DEFAULT_SETTINGS), overrides: {}, edits: {},
  dayOverrides: {}, targets: {}, painCleared: {}, deload: null, planStart: null, sessions: [], sets: [], body: [], draft: null,
  coachOn: false, equipProfiles: null,
};
const KV = ['profiles', 'settings', 'overrides', 'edits', 'dayOverrides', 'targets', 'painCleared', 'deload', 'planStart', 'draft', 'coachOn'];
export const today = () => (globalThis.__TODAY__ || iso());

export async function load() {
  for (const k of KV) { const v = await db.kvGet(k); if (v != null) S[k] = v; }
  S.settings = { ...structuredClone(DEFAULT_SETTINGS), ...S.settings, rest: { ...DEFAULT_SETTINGS.rest, ...(S.settings.rest || {}) }, increments: { ...DEFAULT_SETTINGS.increments, ...(S.settings.increments || {}) } };
  S.profile = S.profiles.length ? S.profiles[S.profiles.length - 1].profile : null;
  S.sessions = (await db.all('sessions')).filter((s) => !s._del);
  S.sets = (await db.all('sets')).filter((s) => !s._del);
  S.body = (await db.all('body')).filter((s) => !s._del);
  cache.clear(); S.ready = true;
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
  if (ov && ov.type === 'moveIn') return { templateId: ov.templateId, template: plan.templates[ov.templateId] || Object.values(plan.templates)[0], status: 'movedIn', from: ov.from, deload: dl };
  const tid = plan.schedule[weekday(date)];
  if (!tid) return null;
  if (dl && dl.mode === 'rest') return { templateId: tid, template: plan.templates[tid], status: 'deloadRest', deload: dl };
  if (ov && ov.type === 'skip') return { templateId: tid, template: plan.templates[tid], status: 'skipped' };
  if (ov && ov.type === 'movedOut') return { templateId: tid, template: plan.templates[tid], status: 'movedOut', to: ov.to };
  return { templateId: tid, template: plan.templates[tid], status: 'planned', deload: dl };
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
export async function clearOverride(date) { const o = { ...S.dayOverrides }; const ov = o[date]; delete o[date]; if (ov && ov.type === 'movedOut') delete o[ov.to]; if (ov && ov.type === 'moveIn') delete o[ov.from]; await setKV('dayOverrides', o); }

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
  for (let d = ws; d <= we; d = addDays(d, 1)) { const p = plannedFor(d); if (!p || p.status === 'deloadRest' || p.status === 'movedOut') continue; planned++; if (p.status === 'skipped') skipped++; }
  const ses = doneSessions().filter((s) => s.date >= ws && s.date <= we);
  const muscles = Object.fromEntries(Object.keys(MUSCLES).map((m) => [m, { direct: 0, indirect: 0 }]));
  let cardio = 0;
  for (const s of ses) {
    for (const st of setsOfSession(s.id)) { if (st.type === 'warmup') continue; const ex = EX[st.exId]; muscles[ex.primary].direct++; ex.secondary.forEach((m) => { muscles[m].indirect += 0.5; }); }
    if (s.cardioDone) cardio += Number(s.cardioDone) || 0;
  }
  return { ws, we, planned, skipped, done: ses.filter((s) => s.status === 'done').length, partial: ses.filter((s) => s.status === 'partial').length, sessions: ses, muscles, cardio };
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
