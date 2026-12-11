// שרת ״המדריך שלי ל־GTA 6״: ממשק נתונים, קבצי האפליקציה ובדיקת עדכונים אוטומטית כל 6 שעות.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { db, now, J } from './db.js';
import { runCheck, isRunning, lastSuccessfulCheck, lastCheck } from './ingest.js';
import { assertPublicUrl } from './fetcher.js';
import { llmEnabled } from './llm.js';
import { REGIONS } from '../public/js/shared/regions.js';

const PUBLIC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../public');
const PORT = +process.env.PORT || 8080;
const INTERVAL_H = +process.env.CHECK_INTERVAL_HOURS || 6;
const ACCESS = process.env.APP_ACCESS_CODE || '';

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8' };

const send = (res, code, obj) => { res.writeHead(code, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }); res.end(JSON.stringify(obj)); };
const fail = (status, msg) => Object.assign(new Error(msg), { status });
async function body(req) {
  let s = ''; for await (const c of req) { s += c; if (s.length > 200000) throw fail(413, 'גדול מדי'); }
  try { return s ? JSON.parse(s) : {}; } catch { throw fail(400, 'JSON לא תקין'); }
}
function device(req) {
  const d = String(req.headers['x-device'] || '');
  if (!/^[a-zA-Z0-9_-]{8,64}$/.test(d)) throw fail(400, 'מזהה מכשיר חסר');
  db.prepare('INSERT OR IGNORE INTO devices(id, state, updated_at) VALUES(?, ?, ?)').run(d, '{}', now());
  return d;
}

function entityOut(e) {
  return { id: e.id, type: e.type, ...J(e.data, {}), verify_level: e.verify_level, sources: J(e.sources, []),
    first_seen_at: e.first_seen_at, updated_at: e.updated_at, checked_at: e.checked_at };
}
export function dataPayload() {
  const entities = {};
  for (const t of ['mission', 'place', 'money', 'code', 'code_method', 'event', 'fix', 'region']) entities[t] = [];
  for (const e of db.prepare('SELECT * FROM entities WHERE removed=0 ORDER BY id').all()) (entities[e.type] ||= []).push(entityOut(e));
  const guides = db.prepare(`SELECT p.url, p.title, p.summary_he, p.published_at, p.modified_at, p.checked_at, p.kind, s.name AS source
    FROM pages p JOIN sources s ON s.id=p.source_id WHERE p.game_ok=1 AND p.kind IN ('guide','official') ORDER BY COALESCE(p.modified_at,p.published_at,p.checked_at) DESC LIMIT 200`).all();
  const news = db.prepare('SELECT * FROM news ORDER BY date DESC, id DESC LIMIT 60').all().map((n) => ({ ...n, sources: J(n.sources, []) }));
  const sources = db.prepare('SELECT id,name,url,kind,enabled,map_allowed,last_checked_at,last_ok_at,last_error,last_status,method FROM sources ORDER BY kind DESC, id').all();
  const lc = lastCheck();
  const placed = entities.place.filter((p) => p.x != null);
  const coverage = REGIONS.map((r) => ({ key: r.key, name_he: r.name_he, name_en: r.name_en,
    confirmed: entities.region.some((x) => x.key === r.key),
    exact: placed.filter((p) => p.region === r.key).length,
    approx: entities.place.filter((p) => p.x == null && p.region === r.key).length }));
  return { entities, guides, news, sources, coverage, llm: llmEnabled(), checking: isRunning(), intervalHours: INTERVAL_H,
    lastOk: lastSuccessfulCheck(), lastCheck: lc && { started_at: lc.started_at, finished_at: lc.finished_at, ok: !!lc.ok, trigger: lc.trigger,
      error: lc.summary?.error, sources: (lc.summary?.sources || []).map((s) => ({ name: s.name, ok: s.ok, error: s.error, records: s.records, pages: s.pages, articles: s.articles, method: s.method })) },
    mapBase: { kind: 'schematic', note: 'מפה סכמטית בלבד — עדיין אין מפת בסיס מאומתת שמותרת להצגה באפליקציה' },
    serverTime: now() };
}

async function api(req, res, url) {
  const p = url.pathname, m = req.method;
  if (p === '/api/health') return send(res, 200, { ok: true });
  if (ACCESS && req.headers['x-access'] !== ACCESS) throw fail(401, 'נדרש קוד גישה');
  if (p === '/api/data' && m === 'GET') return send(res, 200, dataPayload());

  if (p === '/api/me' && m === 'GET') {
    const d = device(req);
    return send(res, 200, { state: J(db.prepare('SELECT state FROM devices WHERE id=?').get(d).state, {}),
      marks: db.prepare('SELECT entity_id, kind, at FROM marks WHERE device=?').all(d),
      pins: db.prepare('SELECT id, x, y, note, created_at FROM pins WHERE device=? ORDER BY id').all(d) });
  }
  if (p === '/api/me' && m === 'PUT') {
    const d = device(req); const b = await body(req);
    db.prepare('UPDATE devices SET state=?, updated_at=? WHERE id=?').run(JSON.stringify(b.state || {}), now(), d);
    return send(res, 200, { ok: true });
  }
  if (p === '/api/marks' && m === 'POST') {
    const d = device(req); const b = await body(req);
    if (!['done', 'visited', 'collected', 'favorite', 'dismissed'].includes(b.kind)) throw fail(400, 'סימון לא מוכר');
    if (!b.entity_id || String(b.entity_id).length > 200) throw fail(400, 'חסר מזהה');
    if (b.on) db.prepare('INSERT OR REPLACE INTO marks(device, entity_id, kind, at) VALUES(?,?,?,?)').run(d, b.entity_id, b.kind, now());
    else db.prepare('DELETE FROM marks WHERE device=? AND entity_id=? AND kind=?').run(d, b.entity_id, b.kind);
    return send(res, 200, { ok: true });
  }
  if (p === '/api/pins' && m === 'POST') {
    const d = device(req); const b = await body(req);
    if (!(b.x >= 0 && b.x <= 1000 && b.y >= 0 && b.y <= 1000)) throw fail(400, 'מיקום לא תקין');
    const id = db.prepare('INSERT INTO pins(device,x,y,note,created_at) VALUES(?,?,?,?,?)').run(d, +b.x, +b.y, String(b.note || '').slice(0, 500), now()).lastInsertRowid;
    return send(res, 200, { id: Number(id) });
  }
  const pin = p.match(/^\/api\/pins\/(\d+)$/);
  if (pin && m === 'DELETE') { const d = device(req); db.prepare('DELETE FROM pins WHERE id=? AND device=?').run(+pin[1], d); return send(res, 200, { ok: true }); }
  if (pin && m === 'PUT') { const d = device(req); const b = await body(req); db.prepare('UPDATE pins SET note=? WHERE id=? AND device=?').run(String(b.note || '').slice(0, 500), +pin[1], d); return send(res, 200, { ok: true }); }

  if (p === '/api/sources' && m === 'POST') {
    const b = await body(req);
    let u; try { u = (await assertPublicUrl(String(b.url || '').trim())).href; } catch (e) { throw fail(400, e.message || 'כתובת לא תקינה'); }
    const name = String(b.name || new URL(u).host).slice(0, 120);
    db.prepare(`INSERT INTO sources(name,url,kind,created_at) VALUES(?,?,'user',?) ON CONFLICT(url) DO UPDATE SET enabled=1`).run(name, u, now());
    return send(res, 200, { ok: true, source: db.prepare('SELECT * FROM sources WHERE url=?').get(u) });
  }
  const src = p.match(/^\/api\/sources\/(\d+)$/);
  if (src && m === 'DELETE') {
    const s = db.prepare('SELECT * FROM sources WHERE id=?').get(+src[1]);
    if (!s) throw fail(404, 'לא נמצא');
    if (s.kind === 'official') throw fail(400, 'מקור רשמי — אפשר רק להשבית');
    db.prepare('DELETE FROM records WHERE source_id=?').run(s.id); db.prepare('DELETE FROM pages WHERE source_id=?').run(s.id); db.prepare('DELETE FROM sources WHERE id=?').run(s.id);
    return send(res, 200, { ok: true });
  }
  if (src && m === 'PATCH') { const b = await body(req); db.prepare('UPDATE sources SET enabled=? WHERE id=?').run(b.enabled ? 1 : 0, +src[1]); return send(res, 200, { ok: true }); }

  if (p === '/api/check-now' && m === 'POST') {
    const lc = lastCheck();
    if (!isRunning() && lc && Date.now() - new Date(lc.started_at) < 60000 && process.env.NODE_ENV === 'production') throw fail(429, 'בדיקה רצה לפני פחות מדקה — נסה שוב עוד רגע');
    const r = await runCheck('manual');
    return send(res, 200, { ok: r.ok, news: r.news, sources: r.sources.map((s) => ({ name: s.name, ok: s.ok, error: s.error, records: s.records })) });
  }
  throw fail(404, 'לא נמצא');
}

function serveStatic(req, res, url) {
  let f = path.normalize(path.join(PUBLIC, decodeURIComponent(url.pathname)));
  if (!f.startsWith(PUBLIC)) { res.writeHead(403); return res.end(); }
  if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) f = path.join(PUBLIC, 'index.html');
  const ext = path.extname(f);
  res.writeHead(200, { 'content-type': MIME[ext] || 'application/octet-stream',
    'cache-control': ext === '.html' || f.endsWith('sw.js') ? 'no-cache' : 'public, max-age=300',
    'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer' });
  fs.createReadStream(f).pipe(res);
}

export function createServer() {
  return http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://x');
    try {
      if (url.pathname.startsWith('/api/')) await api(req, res, url);
      else serveStatic(req, res, url);
    } catch (e) {
      if (!e.status) console.error(e);
      send(res, e.status || 500, { error: e.status ? e.message : 'שגיאת שרת' });
    }
  });
}

// בדיקה אוטומטית בשרת — רצה גם כשהאפליקציה בטלפון סגורה
export function startScheduler() {
  const tick = () => {
    const last = db.prepare('SELECT started_at FROM checks ORDER BY id DESC LIMIT 1').get();
    if (!last || Date.now() - new Date(last.started_at) >= INTERVAL_H * 3600000) {
      runCheck('schedule').then((r) => console.log(`[check] ${now()} ok=${r.ok} news=${r.news.length}`)).catch((e) => console.error('[check] failed', e.message));
    }
  };
  setTimeout(tick, 5000);
  return setInterval(tick, 10 * 60000);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  createServer().listen(PORT, () => console.log(`GTA 6 guide on :${PORT}`));
  if (process.env.DISABLE_SCHEDULER !== '1') startScheduler();
}
