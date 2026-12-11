// לוגיקה משותפת: מצב התקדמות, המלצות, חיפוש משימות וקודים, קרבה במפה.
// רצה גם באפליקציה וגם בבדיקות (Node).
import { norm, tokens, jaccard, moneyRange } from './text.js';
import { REGIONS, regionCenter } from './regions.js';

// ===== סימונים =====
export function marksIndex(list = []) {
  const m = new Map();
  for (const x of list) { if (!m.has(x.entity_id)) m.set(x.entity_id, new Set()); m.get(x.entity_id).add(x.kind); }
  return m;
}
export const has = (marks, id, kind) => !!marks.get(id)?.has(kind);

export const isVerified = (e) => e && (e.verify_level === 'official' || e.verify_level === 'multi');
export const byKey = (data, type, key) => key ? (data.entities[type] || []).find((e) => e.key === key) || null : null;
export const byId = (data, id) => {
  if (!id) return null;
  const [type] = id.split(':');
  return (data.entities[type] || []).find((e) => e.id === id) || null;
};

// משימה נחשבת גמורה אם סימנתי ״סיימתי״ או אם היא לפני המשימה האחרונה שסיימתי לפי הסדר במשחק
export function missionDone(data, me, marks, m) {
  if (has(marks, m.id, 'done')) return true;
  const last = me?.profile?.lastMission ? byId(data, me.profile.lastMission) : null;
  if (last && m.order != null && last.order != null && m.order <= last.order) return true;
  if (me?.profile?.stage === 'finished' && m.order != null) return true;
  return false;
}
export function missionAvailable(data, me, marks, m) {
  if (missionDone(data, me, marks, m)) return false;
  return (m.prerequisites || []).every((k) => { const p = byKey(data, 'mission', k); return !p || missionDone(data, me, marks, p); });
}
export function requirementsMet(data, me, marks, list = []) {
  return list.every((k) => { const p = byKey(data, 'mission', k); return !p || missionDone(data, me, marks, p); });
}

// מקום ↔ הזדמנות כסף: אותו פרס יכול להיות מסומן מהמפה או ממסך הכסף
export function placeOfMoney(data, mo) {
  return byKey(data, 'place', mo.place) || (data.entities.place || []).find((p) => p.money === mo.key || (p.items || []).some((i) => i.money === mo.key)) || null;
}
export function moneyOfPlace(data, pl) {
  const keys = new Set([pl.money, ...(pl.items || []).map((i) => i.money)].filter(Boolean));
  return (data.entities.money || []).filter((m) => keys.has(m.key) || m.place === pl.key);
}
export function moneyCollected(data, marks, mo) {
  if (has(marks, mo.id, 'collected') || has(marks, mo.id, 'done')) return true;
  const pl = placeOfMoney(data, mo);
  return !!(pl && mo.one_time && has(marks, pl.id, 'collected'));
}
export function moneyAvailable(data, me, marks, mo) {
  if (mo.one_time && moneyCollected(data, marks, mo)) return false;
  return requirementsMet(data, me, marks, mo.requires_missions);
}
export const profit = (mo) => {
  const r = mo.reward_min ?? mo.reward_max; if (r == null) return null;
  return r - (mo.cost || 0);
};
export const profitRate = (mo) => (profit(mo) != null && mo.minutes ? profit(mo) / mo.minutes : null);

export function placeXY(data, pl) {
  if (!pl) return null;
  if (pl.x != null && pl.y != null) return { x: pl.x, y: pl.y, exact: true };
  const r = REGIONS.find((x) => x.key === pl.region);
  if (!r) return null;
  const [x, y] = regionCenter(r);
  return { x, y, exact: false, r: 70 };
}
export function itemsLeft(pl, marks) {
  const items = (pl.items || []).filter((i) => i.collectible);
  if (has(marks, pl.id, 'collected')) return 0;
  return items.filter((i) => !has(marks, `${pl.id}#${i.key}`, 'collected')).length;
}

// ===== המלצות למסך ״היום״ =====
export const GOALS = {
  money: 'להרוויח כסף', story: 'להתקדם בסיפור', explore: 'לגלות מקום חדש', collect: 'לאסוף פריטים', any: 'מה שהכי מתאים',
};
export function recommend(data, me, marks, { goal = 'any', minutes = 30, exclude = [] } = {}) {
  const out = [];
  const interests = new Set(me?.profile?.interests || []);
  const fit = (min) => (min == null ? 0 : min <= minutes ? 30 : min <= minutes * 1.5 ? 5 : -60);
  const skip = new Set(exclude);
  for (const m of data.entities.mission || []) {
    if (skip.has(m.id) || !missionAvailable(data, me, marks, m)) continue;
    const pl = byKey(data, 'place', m.start_place);
    const first = m.steps?.[0]?.hints?.[0] || m.start_he || (pl ? `סע אל ${pl.name_he || pl.name_en}` : null);
    out.push({ id: m.id, kind: 'mission', entity: m, place: pl,
      score: (goal === 'story' ? 100 : goal === 'any' ? 40 : 0) + fit(m.est_minutes) + (interests.has('story') ? 20 : 0) + (m.order != null ? 15 - Math.min(15, m.order / 10) : 0),
      title: m.name_he || m.name_en, name_en: m.name_en,
      why: [`המשימה הבאה שזמינה לך${m.est_minutes ? ` · כ־${m.est_minutes} דקות` : ''}`, m.reward_he || (m.reward_money ? `תגמול ${moneyRange(m.reward_money)}` : null)].filter(Boolean).join(' · '),
      first });
  }
  for (const mo of data.entities.money || []) {
    if (skip.has(mo.id) || !moneyAvailable(data, me, marks, mo)) continue;
    const pr = profit(mo), rate = profitRate(mo);
    out.push({ id: mo.id, kind: 'money', entity: mo, place: placeOfMoney(data, mo),
      score: (goal === 'money' ? 100 : goal === 'any' ? 35 : 0) + fit(mo.minutes) + (interests.has('money') ? 20 : 0) + (rate ? Math.min(40, rate / 500) : 0) + (mo.one_time ? 5 : 0),
      title: mo.name_he || mo.name_en, name_en: mo.name_en,
      why: [pr != null ? `רווח ${moneyRange(mo.reward_min - (mo.cost || 0), mo.reward_max != null ? mo.reward_max - (mo.cost || 0) : null)}` : null,
        mo.minutes ? `כ־${mo.minutes} דקות` : null, mo.one_time ? 'פרס חד־פעמי' : mo.one_time === false ? 'אפשר לחזור על זה' : null].filter(Boolean).join(' · ') || 'דרך להרוויח כסף שזמינה לך',
      first: mo.start_he || mo.how_he });
  }
  for (const pl of data.entities.place || []) {
    if (skip.has(pl.id)) continue;
    if (pl.requires_mission && !requirementsMet(data, me, marks, [pl.requires_mission])) continue;
    const visited = has(marks, pl.id, 'visited');
    const left = itemsLeft(pl, marks);
    const wantsCollect = goal === 'collect' && left > 0;
    const wantsExplore = (goal === 'explore' || goal === 'any') && !visited;
    if (!wantsCollect && !wantsExplore) continue;
    out.push({ id: pl.id, kind: 'place', entity: pl, place: pl,
      score: (wantsCollect ? 100 : goal === 'explore' ? 100 : 20) + (interests.has('explore') || interests.has('collect') ? 15 : 0) + (['secret', 'special'].includes(pl.kind) ? 10 : 0) + (pl.x != null ? 10 : 0),
      title: pl.name_he || pl.name_en, name_en: pl.name_en,
      why: wantsCollect ? `נשארו כאן ${left} פריטים לאסוף` : 'מקום שעוד לא ביקרת בו' + (pl.what_he ? ` · ${pl.what_he}` : ''),
      first: pl.how_to_get_he || pl.identify_he });
  }
  for (const r of out) if (isVerified(r.entity)) r.score += 10;
  out.sort((a, b) => b.score - a.score);
  return out.slice(0, 3);
}

// ===== חיפוש משימות בשפה חופשית =====
const INTENTS = [
  { tag: 'trigger', re: /(סימון|סמן|נקוד|יעד|marker|waypoint|blip|checkpoint).*(לא|won|not|stuck|תקוע|נתקע)|לא מתקדמ|לא ממשיכ|לא קורה כלום|won'?t (progress|start|trigger)|not (progress|trigger)|stuck/i },
  { tag: 'find', re: /לא מוצא|לא מוצאת|איפה (ה|נמצא)|where is|can'?t find|cannot find/i },
  { tag: 'combat', re: /(אני )?מת |נהרג|קשה מדי|יורים|כל הזמן מת|die|dying|too hard|killed/i },
  { tag: 'chase', re: /בורח|מרדף|משטרה|כוכבים|wanted|escape|chase|police|lose the cops/i },
  { tag: 'timer', re: /זמן נגמר|טיימר|מספיק זמן|timer|time runs out|out of time/i },
  { tag: 'stealth', re: /מזהים אותי|התגנב|שקט|stealth|spotted|detected/i },
];
export function detectIntents(q) { return INTENTS.filter((i) => i.re.test(q)).map((i) => i.tag); }

export function searchMissions(missions, q) {
  const qn = norm(q); const qt = tokens(q);
  if (!qn) return [];
  const intents = detectIntents(q);
  const res = [];
  for (const m of missions) {
    const names = [m.name_he, m.name_en, ...(m.aliases || [])].filter(Boolean).map(norm);
    let nameScore = 0;
    for (const n of names) {
      if (!n) continue;
      if (qn.includes(n) || n.includes(qn)) nameScore = Math.max(nameScore, 30);
      nameScore = Math.max(nameScore, Math.round(jaccard(qt, tokens(n)) * 25));
    }
    if (nameScore) res.push({ mission: m, step: null, score: nameScore + (intents.length ? 0 : 5), why: 'שם המשימה' });
    for (const s of m.steps || []) {
      const st = tokens([s.title_he, s.title_en, ...(s.hints || []), ...(s.tags || [])].join(' '));
      const overlap = qt.filter((w) => st.includes(w)).length;
      const tagHit = intents.filter((t) => (s.tags || []).includes(t)).length;
      const score = tagHit * 12 + overlap * 3 + (nameScore ? 10 : 0);
      if (tagHit || overlap >= 2 || (nameScore && overlap)) res.push({ mission: m, step: s, score, why: tagHit ? 'מתאים לבעיה שתיארת' : 'מילים מהשלב' });
    }
  }
  res.sort((a, b) => b.score - a.score);
  const seen = new Set();
  return res.filter((r) => { const k = r.mission.id + '|' + (r.step?.key || ''); if (seen.has(k)) return false; seen.add(k); return true; }).slice(0, 12);
}

// ===== חיפוש קודים לפי מה שרוצים שיקרה =====
export const CODE_TOPICS = [
  { key: 'money', he: 'כסף', re: /כסף|מזומנ|דולר|עשיר|money|cash|\$/i },
  { key: 'weapons', he: 'נשק', re: /נשק|רוב|תחמוש|כדור|weapon|gun|ammo/i },
  { key: 'health', he: 'בריאות ושריון', re: /בריאות|חיים|שריון|מגן|health|armou?r|invincib|אלמוות|בלתי פגיע/i },
  { key: 'wanted', he: 'משטרה', re: /משטר|כוכב|מבוקש|שוטר|wanted|police|cops/i },
  { key: 'vehicle', he: 'רכבים', re: /רכב|מכונית|אופנוע|מסוק|מטוס|סירה|vehicle|car|bike|heli|plane|boat|spawn/i },
  { key: 'weather', he: 'מזג אוויר', re: /מזג|גשם|שמש|סערה|ערפל|weather|rain|sun|storm|fog/i },
  { key: 'movement', he: 'תנועה', re: /קפיצ|ריצה|מהיר|שחי|נפיל|jump|run|fast|swim|fall|parachute|מצנח/i },
  { key: 'world', he: 'עולם ומצבים', re: /זמן|האט|slow|gravity|כבידה|time|drunk|שיכור|filter|פילטר/i },
];
export function codeTopic(q) { return CODE_TOPICS.find((t) => t.re.test(q)) || null; }
export function searchCodes(codes, q) {
  const qn = norm(q); if (!qn) return codes;
  const qt = tokens(q); const topic = codeTopic(q);
  return codes.map((c) => {
    const hay = [c.name_he, c.name_en, c.effect_he, c.category_he, ...(c.keywords_he || [])].filter(Boolean).join(' ');
    const ht = tokens(hay);
    let s = qt.filter((w) => ht.some((h) => h.startsWith(w) || w.startsWith(h))).length * 5;
    if (norm(hay).includes(qn)) s += 20;
    if (topic && topic.re.test(hay)) s += 15;
    return { c, s };
  }).filter((x) => x.s > 0).sort((a, b) => b.s - a.s).map((x) => x.c);
}
export function codeForPlatform(c, platform = 'PS5') {
  const want = platform === 'PS5PRO' ? ['PS5PRO', 'PS5'] : [platform];
  return (c.platforms || []).some((p) => want.includes(p.replace(/\s/g, '').toUpperCase()));
}

// ===== קרבה במפת המשחק =====
export function nearby(data, here, { limit = 12 } = {}) {
  if (!here) return [];
  const out = [];
  for (const pl of data.entities.place || []) {
    const xy = placeXY(data, pl); if (!xy) continue;
    const d = Math.hypot(xy.x - here.x, xy.y - here.y);
    out.push({ place: pl, d, exact: xy.exact });
  }
  out.sort((a, b) => (a.exact === b.exact ? a.d - b.d : a.exact ? -1 : 1));
  return out.slice(0, limit);
}
export function distanceTo(data, here, pl) {
  const xy = placeXY(data, pl); if (!xy || !here) return null;
  return Math.hypot(xy.x - here.x, xy.y - here.y);
}
