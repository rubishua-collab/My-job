// איחוד רשומות מכל המקורות לישות אחת, קביעת רמת אימות, זיהוי שינויים ויצירת ידיעות ״מה חדש״.
import { db, now, J, tx } from './db.js';
import { criticalSignature } from './normalize.js';
import { REGIONS } from '../public/js/shared/regions.js';
import { norm, moneyRange } from '../public/js/shared/text.js';

const host = (u) => { try { return new URL(u).host.replace(/^www\./, ''); } catch { return u; } };
// הרשומה העדכנית ביותר (לפי מועד השינוי בפועל) גוברת; בתיקו — העשירה יותר
const when = (r) => r.modified_at || r.changed_at || r.published_at || r.checked_at;
const richness = (d) => Object.values(d || {}).filter((v) => v != null && !(Array.isArray(v) && !v.length)).length;
const UNION = new Set(['platforms', 'aliases', 'keywords_he']);
const DAY = 86400000;

export function rebuild({ checkStartedAt, results = [] } = {}) {
  const t = now();
  const sources = new Map(db.prepare('SELECT * FROM sources').all().map((s) => [s.id, s]));
  const okSources = new Set(results.filter((r) => r.ok).map((r) => r.id));
  const prevOk = db.prepare('SELECT started_at FROM checks WHERE ok=1 AND started_at < ? ORDER BY id DESC LIMIT 1').get(checkStartedAt || t);
  // מקור שזו הבדיקה המוצלחת הראשונה שלו — התוכן שלו נקלט כבסיס, בלי הצפת ״מה חדש״
  const firstTimeSources = new Set(results.filter((r) => r.ok && r.firstOk).map((r) => r.id));

  const groups = new Map();
  for (const r of db.prepare('SELECT * FROM records').all()) {
    const k = `${r.type}:${r.key}`;
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push({ ...r, data: J(r.data), src: sources.get(r.source_id) });
  }
  // אזורים: מאומתים כשהשם מופיע בעמוד רשמי של Rockstar
  const officialText = db.prepare(`SELECT p.url, p.text, p.checked_at, p.published_at FROM pages p JOIN sources s ON s.id=p.source_id WHERE s.kind='official'`).all();
  for (const reg of REGIONS) {
    const hit = officialText.find((p) => [reg.name_en, ...(reg.aliases || [])].some((n) => (p.text || '').toLowerCase().includes(n.toLowerCase())));
    if (hit) groups.set(`region:${reg.key}`, [{ type: 'region', key: reg.key, source_id: null, page_url: hit.url, checked_at: hit.checked_at,
      published_at: hit.published_at, data: { type: 'region', key: reg.key, name_en: reg.name_en, name_he: reg.name_he, url: hit.url },
      src: { kind: 'official', name: 'Rockstar Games', id: 0 } }]);
  }

  const old = new Map(db.prepare('SELECT * FROM entities').all().map((e) => [e.id, { ...e, data: J(e.data), sources: J(e.sources, []) }]));
  const events = [];
  const touched = new Set();

  tx(() => {
    for (const [id, recs] of groups) {
      recs.sort((a, b) => String(when(a)).localeCompare(String(when(b))) || richness(a.data) - richness(b.data));
      const data = {};
      for (const r of recs) for (const [k, v] of Object.entries(r.data)) {
        if (v == null || (Array.isArray(v) && !v.length)) continue;
        data[k] = UNION.has(k) && Array.isArray(data[k]) ? [...new Set([...data[k], ...v])] : v;
      }
      const latest = recs[recs.length - 1];
      let level = 'single';
      if (recs.some((r) => r.src?.kind === 'official')) level = 'official';
      else {
        const sig = criticalSignature(latest.data);
        const hosts = new Set(recs.filter((r) => criticalSignature(r.data) === sig).map((r) => host(r.page_url)));
        if (hosts.size >= 2) level = 'multi';
      }
      const srcList = recs.map((r) => ({ source: r.src?.name || '', kind: r.src?.kind || 'user', url: r.page_url, host: host(r.page_url),
        published_at: r.published_at, modified_at: r.modified_at, checked_at: r.checked_at })).reverse();
      const prev = old.get(id);
      const type = latest.type;
      const firstSeenRecs = recs.every((r) => firstTimeSources.has(r.source_id));
      touched.add(id);
      if (!prev || prev.removed) {
        db.prepare(`INSERT OR REPLACE INTO entities(id,type,data,verify_level,sources,first_seen_at,updated_at,checked_at,removed) VALUES(?,?,?,?,?,?,?,?,0)`)
          .run(id, type, JSON.stringify(data), level, JSON.stringify(srcList), prev?.first_seen_at || t, t, t);
        events.push({ kind: 'new', id, type, data, level, recs, baseline: !prevOk || firstSeenRecs });
      } else {
        const changed = JSON.stringify(stripMeta(prev.data)) !== JSON.stringify(stripMeta(data)) || prev.verify_level !== level;
        db.prepare('UPDATE entities SET data=?, verify_level=?, sources=?, checked_at=?, updated_at=? WHERE id=?')
          .run(JSON.stringify(data), level, JSON.stringify(srcList), t, changed ? t : prev.updated_at, id);
        if (changed) events.push({ kind: 'changed', id, type, data, prev: prev.data, level, prevLevel: prev.verify_level, recs, baseline: !prevOk });
      }
    }
    // ישות שנעלמה מכל המקורות שלה — רק אם כל המקורות האלה נבדקו בהצלחה עכשיו (אחרת שומרים את המידע האחרון)
    for (const [id, e] of old) {
      if (touched.has(id) || e.removed || id.startsWith('region:')) continue;
      const srcIds = [...sources.values()].filter((s) => e.sources.some((x) => x.source === s.name)).map((s) => s.id);
      if (srcIds.length && srcIds.every((s) => okSources.has(s))) db.prepare('UPDATE entities SET removed=1, updated_at=? WHERE id=?').run(t, id);
    }
  });

  const news = makeNews(events, t);
  return { entities: touched.size, events: events.length, news };
}
const stripMeta = (d) => { const { published_at, modified_at, url, ...rest } = d || {}; return rest; };

const TITLE = (d) => d.name_he || d.title_he || d.name_en || '';
const both = (d) => (d.name_he && d.name_en ? `${d.name_he} (${d.name_en})` : TITLE(d) || d.name_en);

function makeNews(events, t) {
  const created = [];
  const articles = db.prepare(`SELECT url, title, text, published_at, checked_at FROM pages WHERE kind='article' AND game_ok=1`).all();
  const recentLimit = Date.now() - 45 * DAY;
  for (const ev of events) {
    if (ev.baseline) continue;
    const d = ev.data;
    // פרסום חוזר של מידע ישן: רשומה שפורסמה לפני יותר מ־45 יום לא נחשבת חידוש
    const pub = Math.max(...ev.recs.map((r) => +new Date(r.published_at || r.modified_at || r.checked_at)));
    if (ev.kind === 'new' && pub < recentLimit) continue;
    let n = null;
    const name = both(d);
    if (ev.type === 'code' && ev.level !== 'single' && (ev.kind === 'new' || ev.prevLevel === 'single')) {
      n = { topic: 'code', key: `code:verified:${ev.id}`, title: `קוד מאומת חדש: ${name}`,
        changed: `הקוד ״${name}״ אומת ל־GTA VI${d.platforms?.length ? ` (${d.platforms.join(', ')})` : ''}${ev.level === 'multi' ? ' בשני מקורות בלתי תלויים' : ' במקור רשמי'}.`,
        why: d.effect_he ? `מה הוא עושה: ${d.effect_he}. ההוראות המדויקות וההשפעה על גביעים ושמירה — בכרטיס הקוד.` : 'ההוראות המדויקות בכרטיס הקוד.' };
    } else if (ev.type === 'mission' && ev.kind === 'new') {
      n = { topic: 'mission', key: `mission:new:${ev.id}`, title: `מדריך משימה חדש: ${name}`, changed: `נוסף מדריך למשימה ״${name}״.`,
        why: 'אם נתקעת בה — יש עכשיו רמזים מדורגים ופתרון מלא, צעד אחר צעד.' };
    } else if (ev.type === 'money' && ev.kind === 'new') {
      n = { topic: 'money', key: `money:new:${ev.id}`, title: `דרך חדשה להרוויח כסף: ${name}`,
        changed: `נוספה הזדמנות: ${d.how_he || name}${d.reward_min != null ? ` — תגמול ${moneyRange(d.reward_min, d.reward_max)}` : ''}.`,
        why: d.one_time === false ? 'אפשר לחזור עליה שוב ושוב.' : 'שווה לבדוק אם היא זמינה לך כבר עכשיו.' };
    } else if (ev.type === 'money' && ev.kind === 'changed' && rewardChanged(ev.prev, d)) {
      n = { topic: 'reward', key: `reward:${ev.id}:${d.reward_min}-${d.reward_max}`, title: `שינוי בתגמול: ${name}`,
        changed: `התגמול השתנה מ־${moneyRange(ev.prev.reward_min, ev.prev.reward_max)} ל־${moneyRange(d.reward_min, d.reward_max)}.`,
        why: (d.reward_max ?? 0) > (ev.prev.reward_max ?? 0) ? 'עכשיו זה משתלם יותר — עודכן גם במסך הכסף, במפה ובהמלצה היומית.' : 'זה משתלם פחות מבעבר — עודכן גם במסך הכסף, במפה ובהמלצה היומית.' };
    } else if (ev.type === 'place' && ev.kind === 'new' && ['secret', 'special'].includes(d.kind)) {
      n = { topic: 'map', key: `place:new:${ev.id}`, title: `תגלית במפה: ${name}`, changed: d.what_he || `נוספה נקודה חדשה: ${name}.`,
        why: d.how_to_get_he ? `איך מגיעים: ${d.how_to_get_he}` : 'פתח את הנקודה במפה כדי לראות מה יש שם.' };
    } else if (ev.type === 'event' && ev.kind === 'new') {
      n = { topic: 'event', key: `event:new:${ev.id}`, title: `אירוע מוגבל בזמן: ${name}`, changed: d.what_he || name,
        why: d.ends_at ? `מסתיים ב־${new Date(d.ends_at).toLocaleDateString('he-IL')}${d.reward_he ? ` · ${d.reward_he}` : ''}.` : (d.reward_he || '') };
    } else if (ev.type === 'fix' && ev.kind === 'new') {
      n = { topic: 'fix', key: `fix:${ev.id}`, title: d.title_he || 'תוקנה תקלה שחסמה משימה', changed: d.what_he || 'עדכון למשחק תיקן תקלה במשימה.',
        why: 'אם נתקעת במשימה הזאת — נסה שוב אחרי העדכון.' };
    } else if (ev.type === 'region' && ev.kind === 'new') {
      n = { topic: 'area', key: `region:${ev.id}`, title: `אזור אושר במקור הרשמי: ${name}`, changed: `Rockstar מזכירה את האזור ${name} בעמוד הרשמי.`,
        why: 'האזור מסומן עכשיו כמאומת במפה.' };
    }
    if (!n) continue;
    const link = linkFor(ev);
    const mentions = articleMentions(articles, ev.recs.map((r) => r.data));
    const srcs = dedupSources([...ev.recs.map((r) => ({ url: r.page_url, title: r.src?.name, date: r.published_at || r.modified_at })), ...mentions]);
    const date = ev.recs.map((r) => r.modified_at || r.published_at).filter(Boolean).sort().pop() || t;
    const r = db.prepare(`INSERT INTO news(dedup_key, topic, title_he, changed_he, why_he, link_type, link_id, date, sources, created_at)
      VALUES(?,?,?,?,?,?,?,?,?,?) ON CONFLICT(dedup_key) DO UPDATE SET sources=excluded.sources`)
      .run(n.key, n.topic, n.title, n.changed, n.why, link.type, link.id, date, JSON.stringify(srcs), t);
    if (r.changes) created.push(n.key);
  }
  return created;
}

function rewardChanged(a, b) {
  const x = a?.reward_max ?? a?.reward_min, y = b?.reward_max ?? b?.reward_min;
  if (x == null || y == null) return x !== y;
  return Math.abs(y - x) >= Math.max(1000, Math.abs(x) * 0.1) || Math.abs((b.reward_min ?? 0) - (a.reward_min ?? 0)) >= Math.max(1000, Math.abs(a.reward_min ?? 0) * 0.1);
}
function linkFor(ev) {
  if (ev.type === 'fix') return { type: 'mission', id: `mission:${ev.data.mission}` };
  if (ev.type === 'region') return { type: 'region', id: ev.data.key };
  return { type: ev.type, id: ev.id };
}
// כתבות שמדווחות על אותו חידוש מצורפות לידיעה אחת (ולא מופיעות כידיעות נפרדות)
function articleMentions(articles, datas) {
  const names = [...new Set(datas.flatMap((d) => [d.name_en, d.name_he, d.title_he]).filter((x) => x && x.length >= 4).map(norm))];
  if (!names.length) return [];
  return articles.filter((a) => { const t = norm(`${a.title} ${a.text}`); return names.some((n) => t.includes(n)); })
    .map((a) => ({ url: a.url, title: a.title, date: a.published_at }));
}
function dedupSources(list) {
  const seen = new Set(); const out = [];
  for (const s of list) { if (!s.url || seen.has(s.url)) continue; seen.add(s.url); out.push({ ...s, host: host(s.url) }); }
  return out;
}
