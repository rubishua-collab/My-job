// בדיקת עדכונים: עובר על כל המקורות, מוריד מה שמותר, שומר עמודים ורשומות, ואז מאחד ומפרסם ידיעות.
import crypto from 'node:crypto';
import { db, now, J, tx } from './db.js';
import { fetchText, robotsAllowed, resetRobotsCache } from './fetcher.js';
import { isFeed, parseFeed, parseHtml, gameCheck, noiseCheck, relevantLink } from './parse.js';
import { normalizeItem } from './normalize.js';
import { extractPage, llmEnabled } from './llm.js';
import { rebuild } from './merge.js';

const MAX_PAGES = +process.env.MAX_PAGES_PER_SOURCE || 30;
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex').slice(0, 32);

let running = null;
let checkAt = null; // כל השינויים בבדיקה אחת מקבלים אותו זמן — כדי שהשוואה בין מקורות תכריע לפי העשירות ולא לפי סדר הבדיקה
export const isRunning = () => !!running;

export function runCheck(trigger = 'schedule') {
  if (running) return running;
  running = (async () => {
    const started = now();
    checkAt = started;
    const checkId = Number(db.prepare('INSERT INTO checks(trigger, started_at) VALUES(?,?)').run(trigger, started).lastInsertRowid);
    const results = [];
    resetRobotsCache();
    try {
      const sources = db.prepare('SELECT * FROM sources WHERE enabled=1 ORDER BY id').all();
      for (const s of sources) results.push(await checkSource(s));
      const merged = rebuild({ checkStartedAt: started, results });
      const ok = results.some((r) => r.ok) ? 1 : 0;
      const summary = { sources: results, ...merged };
      db.prepare('UPDATE checks SET finished_at=?, ok=?, summary=? WHERE id=?').run(now(), ok, JSON.stringify(summary), checkId);
      return { id: checkId, ok: !!ok, ...summary };
    } catch (e) {
      db.prepare('UPDATE checks SET finished_at=?, ok=0, summary=? WHERE id=?').run(now(), JSON.stringify({ error: String(e.message || e), sources: results }), checkId);
      throw e;
    }
  })().finally(() => { running = null; });
  return running;
}

function upsertPage(source, p, kind) {
  const t = now();
  const hash = sha(`${p.title}\n${p.text}`);
  const old = db.prepare('SELECT hash FROM pages WHERE url=?').get(p.url);
  const g = gameCheck(p.title, p.text);
  const n = kind === 'article' ? noiseCheck(p.title, p.text) : { ok: true };
  const reject = !g.ok ? g.reason : !n.ok ? n.reason : null;
  db.prepare(`INSERT INTO pages(url, source_id, kind, title, text, published_at, modified_at, hash, first_seen_at, checked_at, changed_at, game_ok, reject_reason)
    VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)
    ON CONFLICT(url) DO UPDATE SET title=excluded.title, text=excluded.text, published_at=COALESCE(excluded.published_at, pages.published_at),
      modified_at=COALESCE(excluded.modified_at, pages.modified_at), hash=excluded.hash, checked_at=excluded.checked_at,
      changed_at=CASE WHEN pages.hash IS excluded.hash THEN pages.changed_at ELSE excluded.checked_at END,
      game_ok=excluded.game_ok, reject_reason=excluded.reject_reason, kind=excluded.kind`)
    .run(p.url, source.id, kind, p.title || null, String(p.text || '').slice(0, 200000), p.published_at || null, p.modified_at || null,
      hash, t, t, t, reject ? 0 : 1, reject);
  return { changed: !old || old.hash !== hash, isNew: !old, reject };
}

function saveRecords(source, pageUrl, items, ctx, { replaceSource = false } = {}) {
  const t = now(); let saved = 0; const rejected = [];
  const prev = new Map(db.prepare('SELECT type, key, data, changed_at FROM records WHERE source_id=?').all(source.id).map((r) => [`${r.type}:${r.key}`, r]));
  tx(() => {
    if (replaceSource) db.prepare('DELETE FROM records WHERE source_id=?').run(source.id);
    else db.prepare('DELETE FROM records WHERE source_id=? AND page_url=?').run(source.id, pageUrl);
    for (const raw of items) {
      const { item, reject } = normalizeItem(raw, { ...ctx, pageUrl: raw.url || pageUrl });
      if (reject) { rejected.push(reject); continue; }
      const json = JSON.stringify(item);
      const old = prev.get(`${item.type}:${item.key}`);
      const changedAt = old && old.data === json ? (old.changed_at || checkAt || t) : (checkAt || t);
      db.prepare(`INSERT OR REPLACE INTO records(source_id, page_url, type, key, data, published_at, modified_at, checked_at, changed_at) VALUES(?,?,?,?,?,?,?,?,?)`)
        .run(source.id, item.url || pageUrl, item.type, item.key, json, item.published_at, item.modified_at, t, changedAt);
      saved++;
    }
  });
  return { saved, rejected };
}

async function getAllowed(url) {
  if (!(await robotsAllowed(url))) { const e = new Error('robots.txt של האתר לא מתיר קריאה אוטומטית של העמוד'); e.robots = true; throw e; }
  const r = await fetchText(url);
  if (!r.ok) throw new Error(`האתר החזיר ${r.status}`);
  return r;
}

export async function checkSource(source) {
  const t = now();
  const out = { id: source.id, name: source.name, url: source.url, ok: false, pages: 0, newPages: 0, records: 0, articles: 0, rejected: [], method: null, firstOk: !source.last_ok_at };
  try {
    const r = await getAllowed(source.url);
    const body = r.body.trim();
    if (/json/i.test(r.contentType) || body.startsWith('{')) {
      // פורמט מובנה: gta6guide/v1
      const j = JSON.parse(body);
      if (j.format !== 'gta6guide/v1') throw new Error('קובץ JSON בפורמט לא מוכר (נדרש gta6guide/v1)');
      if (!/^(gta\s*(vi|6))$/i.test(String(j.game || ''))) throw new Error(`הקובץ שייך למשחק אחר: ${j.game}`);
      const mapAllowed = j.map?.allow_in_apps === true;
      if (mapAllowed !== !!source.map_allowed) db.prepare('UPDATE sources SET map_allowed=? WHERE id=?').run(mapAllowed ? 1 : 0, source.id);
      const res = saveRecords(source, r.finalUrl, j.items || [], { game: j.game, platforms: j.platforms, mapSystem: j.map?.system, mapAllowed }, { replaceSource: true });
      out.records = res.saved; out.rejected.push(...res.rejected); out.method = 'JSON (gta6guide/v1)';
      for (const a of j.articles || []) { if (a.url) { upsertPage(source, a, 'article'); out.articles++; } }
      for (const f of j.feeds || []) await readFeed(source, f, out);
    } else if (isFeed(r.contentType, body)) {
      out.method = 'RSS/Atom';
      ingestFeedItems(source, parseFeed(body, r.finalUrl), out);
    } else {
      out.method = 'HTML';
      const page = parseHtml(body, r.finalUrl);
      const kind = source.kind === 'official' ? 'official' : 'guide';
      const pr = upsertPage(source, { url: r.finalUrl, ...page }, kind);
      out.pages++;
      if ((page.text || '').length < 80) out.note = 'העמוד נטען רק דרך JavaScript ואין בו טקסט קריא — אין ממנו תוכן לייבא';
      if (pr.reject && source.kind !== 'official') out.rejected.push(`${r.finalUrl}: ${pr.reject}`);
      for (const f of page.feeds) await readFeed(source, f, out);
      if (out.method === 'HTML' && page.feeds.length) out.method = 'HTML + RSS';
      await maybeExtract(source, { url: r.finalUrl, ...page }, pr, out);
      // עמודים פנימיים רלוונטיים באותו אתר
      const host = new URL(r.finalUrl).host;
      const seen = new Set([r.finalUrl]);
      const links = page.links.filter((l) => { try { const u = new URL(l.url); return u.host === host && !seen.has(u.href) && relevantLink(u.href, l.text) && (seen.add(u.href), true); } catch { return false; } });
      for (const l of links.slice(0, MAX_PAGES)) {
        try {
          const rr = await getAllowed(l.url);
          const pg = parseHtml(rr.body, rr.finalUrl);
          const p2 = upsertPage(source, { url: rr.finalUrl, ...pg }, kind);
          out.pages++; if (p2.isNew) out.newPages++;
          await maybeExtract(source, { url: rr.finalUrl, ...pg }, p2, out);
        } catch (e) { out.rejected.push(`${l.url}: ${e.message}`); }
      }
    }
    out.ok = true;
    db.prepare(`UPDATE sources SET last_checked_at=?, last_ok_at=?, last_error=NULL, last_status=?, last_pages=?, last_records=?, method=? WHERE id=?`)
      .run(t, t, statusText(out), out.pages + out.articles, out.records, out.method, source.id);
  } catch (e) {
    out.error = e.message || String(e);
    if (e.cause?.code) out.error += ` (${e.cause.code})`;
    db.prepare('UPDATE sources SET last_checked_at=?, last_error=?, last_status=? WHERE id=?').run(t, out.error, 'נכשל — מוצג המידע האחרון שנשמר', source.id);
  }
  return out;
}

function statusText(o) {
  const parts = [];
  if (o.records) parts.push(`${o.records} רשומות`);
  if (o.pages) parts.push(`${o.pages} עמודים`);
  if (o.articles) parts.push(`${o.articles} כתבות`);
  if (!parts.length) parts.push('לא נמצא תוכן רלוונטי ל־GTA VI');
  return parts.join(' · ') + (o.note ? ` — ${o.note}` : '');
}

async function readFeed(source, feedUrl, out) {
  try {
    const r = await getAllowed(feedUrl);
    ingestFeedItems(source, parseFeed(r.body, r.finalUrl), out);
  } catch (e) { out.rejected.push(`${feedUrl}: ${e.message}`); }
}
function ingestFeedItems(source, items, out) {
  for (const it of items.slice(0, 100)) {
    const res = upsertPage(source, it, 'article');
    out.articles++;
    if (res.reject) out.rejected.push(`${it.title}: ${res.reject}`);
  }
}

async function maybeExtract(source, page, pr, out) {
  if (pr.reject || !llmEnabled()) return;
  if (!pr.changed && db.prepare('SELECT 1 FROM records WHERE source_id=? AND page_url=? LIMIT 1').get(source.id, page.url)) return;
  try {
    const ex = await extractPage(page);
    if (!ex) return;
    db.prepare('UPDATE pages SET summary_he=? WHERE url=?').run(ex.summary_he || null, page.url);
    const res = saveRecords(source, page.url, ex.items, { published_at: page.published_at, modified_at: page.modified_at });
    out.records += res.saved; out.rejected.push(...res.rejected);
  } catch (e) { out.rejected.push(`${page.url}: חילוץ נכשל — ${e.message}`); }
}

export function lastSuccessfulCheck() {
  return db.prepare('SELECT id, trigger, started_at, finished_at FROM checks WHERE ok=1 ORDER BY id DESC LIMIT 1').get() || null;
}
export function lastCheck() {
  const c = db.prepare('SELECT * FROM checks ORDER BY id DESC LIMIT 1').get();
  return c ? { ...c, summary: J(c.summary) } : null;
}
