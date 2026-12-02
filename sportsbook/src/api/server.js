// שרת ה-API: אתר השחקנים בדומיין הראשי, ופאנל הניהול בדומיין נפרד (admin.*) — אותו קוד, הפרדה לפי Host
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { pool } from '../db/pool.js';
import { publish } from '../db/bus.js';
import { config } from '../lib/config.js';
import { AppError, bad, forbidden, notFound, unauthorized } from '../lib/errors.js';
import { Router, parseCookies, readBody, send, serveStatic, SECURITY_HEADERS } from './http.js';
import { attachWs } from './ws.js';
import * as S from '../domain/sessions.js';
import * as U from '../domain/users.js';
import * as RG from '../domain/rg.js';
import * as T from '../domain/tickets.js';
import * as CAT from '../domain/catalog.js';
import * as REP from '../domain/reports.js';
import * as MAP from '../domain/mapping.js';
import * as COMP from '../domain/compliance.js';
import { audit } from '../domain/audit.js';
import * as IM from '../domain/impersonation.js';
import { getSetting, setSetting } from '../domain/settings.js';
import { migrate } from '../db/migrate.js';
import * as RV from '../domain/reviews.js';
import * as NT from '../domain/notifications.js';
import * as HL from '../domain/health.js';
import { relevantEvents } from '../domain/timing.js';
import { toXlsx } from '../lib/xlsx.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../public');
const COOKIE = { player: 'ob_s', admin: 'ob_adm' };

export function surfaceOf(req) {
  // בפריסה עם שירות נפרד לכל אתר (למשל Render): SURFACE=player / SURFACE=admin קובע את סוג האתר בלי תלות בדומיין
  if (process.env.SURFACE === 'admin' || process.env.SURFACE === 'player') return process.env.SURFACE;
  const host = String(req.headers.host || '').split(':')[0].toLowerCase();
  if (host === config.adminHost || host.startsWith('admin.')) return 'admin';
  return 'player';
}

const ipOf = (req) => String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();
const qs = (url) => Object.fromEntries(url.searchParams.entries());
const cookieOpts = (surface, maxAge) => `HttpOnly; Path=/; Max-Age=${maxAge}; SameSite=${surface === 'admin' ? 'Strict' : 'Lax'}${config.cookieSecure ? '; Secure' : ''}`;

// ===================== אתר השחקנים =====================
const P = new Router();
P.post('/api/login', async (ctx) => {
  const r = await S.login('player', ctx.body.username, ctx.body.password, ctx);
  ctx.setCookie = `${COOKIE.player}=${r.token}; ${cookieOpts('player', r.maxAge)}`;
  return { user: U.publicUser(r.user) };
});
P.post('/api/logout', async (ctx) => { await S.logout(ctx.token); ctx.setCookie = `${COOKIE.player}=; ${cookieOpts('player', 0)}`; return { ok: true }; });
P.get('/api/config', async () => ({ mode: config.mode, brand: await getSetting('brand'), support: await getSetting('support'), server_time: Date.now() }));
P.get('/api/me', async (ctx) => {
  const u = S.requireUser(ctx);
  const restrictions = await RG.activeRestrictions(pool, u.id);
  const profile = await U.getProfile(u, u.id);
  return { user: U.publicUser(u), restrictions, suspended: u.status !== 'active', profile, mode: config.mode, support: await getSetting('support'), impersonation: ctx.impersonation };
});
// כניסה מתוך הניהול: קוד חד־פעמי (מגיע מהפאנל) → הפעלה זמנית בחשבון השחקן, קשורה להפעלה של המנהל
P.post('/api/impersonate', async (ctx) => {
  const r = await IM.redeem(ctx, ctx.body.token);
  ctx.setCookie = `${COOKIE.player}=${r.token}; ${cookieOpts('player', r.maxAge)}`;
  return { user: U.publicUser(r.user) };
});
P.post('/api/impersonate/exit', async (ctx) => {
  if (!ctx.user || !ctx.realUser) throw unauthorized();
  const r = await IM.exitPlayer(ctx);
  ctx.setCookie = `${COOKIE.player}=; ${cookieOpts('player', 0)}`;
  return r;
});
P.get('/api/sports', async (ctx) => { S.requireUser(ctx); return CAT.sportsTree(); });
P.get('/api/matches', async (ctx) => {
  const u = S.requireUser(ctx); const q = qs(ctx.url);
  return CAT.matchesList({ leagueIds: (q.leagues || '').split(',').filter(Boolean), date: q.date || null, sportKey: q.sport || null, today: q.today === '1', favoritesOf: q.fav === '1' ? u.id : null });
});
P.get('/api/live', async (ctx) => { S.requireUser(ctx); return CAT.matchesList({ live: true, sportKey: qs(ctx.url).sport || null }); });
P.get('/api/match/:id', async (ctx) => { S.requireUser(ctx); const m = await CAT.matchDetail(Number(ctx.params.id)); if (!m) throw notFound('המשחק לא נמצא'); return m; });
P.get('/api/search', async (ctx) => { S.requireUser(ctx); return CAT.search(qs(ctx.url).q); });
P.get('/api/favorites', async (ctx) => { const u = S.requireUser(ctx); return (await pool.query('SELECT kind, ref_id FROM favorites WHERE user_id=$1', [u.id])).rows; });
P.post('/api/favorites', async (ctx) => {
  const u = S.requireUser(ctx); const { kind, ref_id, on } = ctx.body;
  if (!['match', 'league'].includes(kind)) throw bad('סוג לא תקין');
  if (on) await pool.query('INSERT INTO favorites(user_id, kind, ref_id) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING', [u.id, kind, Number(ref_id)]);
  else await pool.query('DELETE FROM favorites WHERE user_id=$1 AND kind=$2 AND ref_id=$3', [u.id, kind, Number(ref_id)]);
  return { ok: true };
});
P.post('/api/tickets', async (ctx) => { const u = S.requireUser(ctx); return T.placeTicket(u, ctx.body); });
P.get('/api/tickets', async (ctx) => {
  const u = S.requireUser(ctx); const st = qs(ctx.url).status;
  const ids = (await pool.query(`SELECT id FROM tickets WHERE user_id=$1 ${st === 'open' ? "AND status='open'" : st === 'live' ? "AND is_live" : st === 'settled' ? "AND status<>'open'" : ''} ORDER BY created_at DESC LIMIT 100`, [u.id])).rows;
  return Promise.all(ids.map((r) => T.ticketView(r.id)));
});
P.get('/api/tickets/:id', async (ctx) => {
  const u = S.requireUser(ctx); const t = await T.ticketView(Number(ctx.params.id));
  if (!t || Number(t.user_id) !== Number(u.id)) throw notFound('הטופס לא נמצא');
  return t;
});
P.get('/api/transactions', async (ctx) => {
  const u = S.requireUser(ctx);
  const rows = (await pool.query(`SELECT tx.*, t.ref ticket_ref FROM transactions tx LEFT JOIN tickets t ON t.id=tx.ticket_id WHERE tx.user_id=$1 ORDER BY tx.at DESC, tx.id DESC LIMIT 300`, [u.id])).rows;
  return rows.map((r) => ({ ...r, type_he: REP.TX_HE[r.type] }));
});
P.get('/api/rg', async (ctx) => { const u = S.requireUser(ctx); return RG.rgOverview(u.id); });
P.post('/api/rg/limit', async (ctx) => { const u = S.requireUser(ctx); return RG.setLimit(u, u.id, ctx.body, ctx.ip); });
P.post('/api/rg/restrict', async (ctx) => { const u = S.requireUser(ctx); return RG.selfRestrict(u, ctx.body, ctx.ip); });
P.get('/api/rules', async () => ({ betting: await T.bettingRules(), rg: await getSetting('rg'), support: await getSetting('support'), terms: (await pool.query(`SELECT version, summary_he, body_he, window_ms FROM terms_versions ORDER BY effective_from DESC LIMIT 1`)).rows[0] }));
P.get('/api/time', async () => ({ server: Date.now() }));

// ===================== פאנל הניהול =====================
const A = new Router();
const staff = (ctx) => { if (!ctx.user) throw unauthorized(); if (!ctx.session.mfa_ok) throw new AppError(401, 'MFA_REQUIRED', 'נדרש אימות דו־שלבי'); return ctx.user; };
const owner = (ctx) => { const u = staff(ctx); if (u.role !== 'owner') throw forbidden('פעולה זו שמורה לאדמין הראשי'); return u; };

A.post('/admin-api/login', async (ctx) => {
  const r = await S.login('admin', ctx.body.username, ctx.body.password, ctx);
  ctx.setCookie = `${COOKIE.admin}=${r.token}; ${cookieOpts('admin', r.maxAge)}`;
  return { step: 'totp', totp: await S.totpStatus(r.user) };
});
A.post('/admin-api/totp', async (ctx) => { if (!ctx.user) throw unauthorized(); await S.verifySecondFactor(ctx.token, ctx.user, ctx.body.code, ctx.ip); return { user: U.publicUser(ctx.user) }; });
A.post('/admin-api/logout', async (ctx) => { await S.logout(ctx.token); ctx.setCookie = `${COOKIE.admin}=; ${cookieOpts('admin', 0)}`; return { ok: true }; });
A.get('/admin-api/me', async (ctx) => {
  if (!ctx.user) throw unauthorized();
  if (!ctx.session.mfa_ok) return { step: 'totp', totp: await S.totpStatus(ctx.user) };
  return { user: U.publicUser(ctx.user), mode: config.mode, perm_defs: U.PERM_DEFS, role_he: U.ROLE_HE, child_role: U.CHILD_ROLE[ctx.user.role] || null,
    impersonation: ctx.impersonation, imp_ended: ctx.impEnded, can_login_as: IM.mayLoginAs(ctx.realUser || ctx.user) };
});
// כניסה לחשבון משתמש שמתחתיך (חץ ליד ״פרטים״) ויציאה ממנו
A.post('/admin-api/impersonate', async (ctx) => { staff(ctx); return IM.enter(ctx, ctx.body.user_id); });
A.post('/admin-api/impersonate/exit', async (ctx) => { staff(ctx); return IM.exitAdmin(ctx); });

// --- היררכיה ---
async function childrenWithStats(actor, parentId, q) {
  const parent = await U.getUser(parentId);
  if (!parent) throw notFound();
  await U.assertInScope(actor, parent.id);
  const kids = (await pool.query(`SELECT u.*, (SELECT count(*)::int FROM users c WHERE c.parent_id=u.id) children FROM users u WHERE parent_id=$1 ORDER BY username`, [parent.id])).rows;
  const childRole = U.CHILD_ROLE[parent.role];
  const rep = childRole ? await REP.summary(actor, { from: q.from, to: q.to, group: childRole, under: parent.id }) : { rows: [] };
  const balances = childRole === 'player' ? null : (await pool.query(
    `WITH RECURSIVE t AS (SELECT id, id root FROM users WHERE parent_id=$1 UNION ALL SELECT u.id, t.root FROM users u JOIN t ON u.parent_id=t.id)
     SELECT t.root, coalesce(sum(u.balance) FILTER (WHERE u.role='player'),0)::bigint bal, count(*) FILTER (WHERE u.role='player')::int players FROM t JOIN users u ON u.id=t.id GROUP BY t.root`, [parent.id])).rows;
  const openAll = (await pool.query(
    `WITH RECURSIVE t AS (SELECT id, id root FROM users WHERE parent_id=$1 UNION ALL SELECT u.id, t.root FROM users u JOIN t ON u.parent_id=t.id)
     SELECT t.root, count(tk.id)::int open_now, coalesce(sum(tk.stake),0)::bigint open_now_stake FROM t JOIN tickets tk ON tk.user_id=t.id AND tk.status='open' GROUP BY t.root`, [parent.id])).rows;
  const ancestors = (await pool.query(`WITH RECURSIVE up AS (SELECT id, parent_id, username, role, display_name, 0 d FROM users WHERE id=$1 UNION ALL SELECT u.id, u.parent_id, u.username, u.role, u.display_name, up.d+1 FROM users u JOIN up ON u.id=up.parent_id) SELECT * FROM up ORDER BY d DESC`, [parent.id])).rows;
  const visibleAnc = [];
  for (const a of ancestors) if (actor.role === 'owner' || Number(a.id) === Number(actor.id) || visibleAnc.length) visibleAnc.push({ id: a.id, username: a.username, role: a.role, role_he: U.ROLE_HE[a.role], display_name: a.display_name });
  return {
    parent: U.publicUser(parent), child_role: childRole, child_role_he: U.ROLE_HE[childRole], breadcrumbs: visibleAnc, from: rep.from, to: rep.to,
    rows: kids.map((k) => {
      const s = rep.rows.find((r) => Number(r.key) === Number(k.id)) || {};
      const b = balances?.find((x) => Number(x.root) === Number(k.id));
      const o = openAll.find((x) => Number(x.root) === Number(k.id)) || {};
      return { ...U.publicUser(k), children: k.children, players: b?.players ?? null, balance_total: b ? b.bal : k.balance,
        stakes: s.stakes || 0, tickets: s.tickets || 0, payouts: s.payouts || 0, refunds: s.refunds || 0, corrections: s.corrections || 0, gross: s.gross || 0,
        open_now: o.open_now || 0, open_now_stake: o.open_now_stake || 0 };
    }),
    total: rep.total,
  };
}
A.get('/admin-api/tree', async (ctx) => { const u = staff(ctx); const q = qs(ctx.url); return childrenWithStats(u, Number(q.parent_id || u.id), q); });
A.post('/admin-api/users', async (ctx) => U.createUser(staff(ctx), ctx.body, ctx.ip));
A.get('/admin-api/users/:id', async (ctx) => {
  const u = staff(ctx); const id = Number(ctx.params.id);
  await U.assertInScope(u, id);
  const t = await U.getUser(id);
  const out = { user: U.publicUser(t), parent: t.parent_id ? U.publicUser(await U.getUser(t.parent_id)) : null };
  if (t.role === 'player') {
    out.profile = await U.getProfile(u, id);
    out.restrictions = (await pool.query('SELECT r.*, c.username created_by_name FROM restrictions r LEFT JOIN users c ON c.id=r.created_by WHERE r.user_id=$1 ORDER BY r.id DESC', [id])).rows;
    out.limits = await RG.effectiveLimits(pool, id);
  }
  return out;
});
A.patch('/admin-api/users/:id', async (ctx) => U.updateUser(staff(ctx), Number(ctx.params.id), ctx.body, ctx.ip));
A.post('/admin-api/users/:id/balance', async (ctx) => U.adjustBalance(staff(ctx), Number(ctx.params.id), Math.round(Number(ctx.body.amount) * 100), ctx.body.note, ctx.ip));
A.post('/admin-api/users/:id/block', async (ctx) => RG.operatorBlock(staff(ctx), Number(ctx.params.id), ctx.body, ctx.ip));
A.post('/admin-api/restrictions/:id/lift', async (ctx) => {
  const u = staff(ctx);
  const r = (await pool.query('SELECT user_id FROM restrictions WHERE id=$1', [Number(ctx.params.id)])).rows[0];
  if (!r) throw notFound();
  await U.assertInScope(u, r.user_id);
  return RG.liftRestriction(u, Number(ctx.params.id), ctx.ip);
});
A.get('/admin-api/users/:id/tickets', async (ctx) => {
  const u = staff(ctx); const id = Number(ctx.params.id); await U.assertInScope(u, id);
  const ids = (await pool.query(`WITH RECURSIVE tree AS (SELECT id FROM users WHERE id=$1 UNION ALL SELECT x.id FROM users x JOIN tree ON x.parent_id=tree.id)
    SELECT t.id FROM tickets t WHERE t.user_id IN (SELECT id FROM tree) ORDER BY t.created_at DESC LIMIT 200`, [id])).rows;
  return Promise.all(ids.map((r) => T.ticketView(r.id)));
});
A.get('/admin-api/users/:id/transactions', async (ctx) => {
  const u = staff(ctx); const id = Number(ctx.params.id); await U.assertInScope(u, id);
  const rows = (await pool.query(`SELECT tx.*, t.ref ticket_ref, a.username actor_name FROM transactions tx LEFT JOIN tickets t ON t.id=tx.ticket_id LEFT JOIN users a ON a.id=tx.actor_id WHERE tx.user_id=$1 ORDER BY tx.at DESC, tx.id DESC LIMIT 500`, [id])).rows;
  return rows.map((r) => ({ ...r, type_he: REP.TX_HE[r.type] }));
});
A.get('/admin-api/tickets/:id', async (ctx) => {
  const u = staff(ctx); const t = await T.ticketView(Number(ctx.params.id));
  if (!t) throw notFound(); await U.assertInScope(u, t.user_id);
  t.transactions = (await pool.query('SELECT * FROM transactions WHERE ticket_id=$1 ORDER BY id', [t.id])).rows.map((r) => ({ ...r, type_he: REP.TX_HE[r.type] }));
  return t;
});

// --- דוחות ---
A.get('/admin-api/reports', async (ctx) => REP.summary(staff(ctx), qs(ctx.url)));
A.get('/admin-api/reports/detail', async (ctx) => REP.detail(staff(ctx), qs(ctx.url)));
A.get('/admin-api/reports.csv', async (ctx) => {
  const u = staff(ctx); REP.assertExport(u);
  const q = qs(ctx.url); const rep = await REP.summary(u, q);
  await audit(null, { actor: u, action: 'ייצוא דוח', after: { from: rep.from, to: rep.to, group: rep.group, under: q.under || null }, ip: ctx.ip });
  ctx.raw = { body: REP.toCsv(rep), headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="report-${rep.from}-${rep.to}.csv"` } };
});

// --- ענפים, ליגות וכיסוי ---
A.get('/admin-api/sports', async (ctx) => { staff(ctx); return CAT.sportsTree({ admin: true }); });
A.patch('/admin-api/sports/:id', async (ctx) => {
  const u = owner(ctx); const id = Number(ctx.params.id);
  const b = (await pool.query('SELECT * FROM sports WHERE id=$1', [id])).rows[0]; if (!b) throw notFound();
  if (ctx.body.enabled && !b.in_package) throw bad('הענף לא כלול בחבילת הספק');
  await pool.query('UPDATE sports SET enabled=$2 WHERE id=$1', [id, !!ctx.body.enabled]);
  await audit(null, { actor: u, action: 'הפעלת/כיבוי ענף', target: { name: b.name_he }, before: { enabled: b.enabled }, after: { enabled: !!ctx.body.enabled }, ip: ctx.ip });
  return { ok: true };
});
A.patch('/admin-api/leagues/:id', async (ctx) => {
  const u = owner(ctx); const id = Number(ctx.params.id);
  const b = (await pool.query('SELECT * FROM leagues WHERE id=$1', [id])).rows[0]; if (!b) throw notFound();
  if (ctx.body.enabled && !b.in_package) throw bad('הליגה לא כלולה בחבילת הספק');
  const after = { enabled: ctx.body.enabled ?? b.enabled, featured: ctx.body.featured ?? b.featured };
  await pool.query('UPDATE leagues SET enabled=$2, featured=$3 WHERE id=$1', [id, !!after.enabled, !!after.featured]);
  await audit(null, { actor: u, action: 'עדכון ליגה', target: { name: b.name_he }, before: { enabled: b.enabled, featured: b.featured }, after, ip: ctx.ip });
  return { ok: true };
});

// --- חיבורים, התאמות ולייב ---
A.get('/admin-api/feeds', async (ctx) => {
  staff(ctx);
  const feeds = (await pool.query('SELECT * FROM feed_status ORDER BY feed')).rows;
  const incidents = (await pool.query('SELECT * FROM feed_incidents ORDER BY id DESC LIMIT 20')).rows;
  const ids = [...new Set(incidents.flatMap((i) => i.affected || []).concat(feeds.flatMap((f) => f.affected || [])))].slice(0, 300);
  const names = ids.length ? (await pool.query('SELECT id, home_he, away_he FROM matches WHERE id = ANY($1)', [ids])).rows : [];
  const lat = (await pool.query(
    `SELECT kind, device, count(*)::int n, percentile_cont(0.5) WITHIN GROUP (ORDER BY ms) p50, percentile_cont(0.95) WITHIN GROUP (ORDER BY ms) p95, max(ms) max
     FROM latency_samples WHERE at > now() - interval '1 hour' GROUP BY kind, device ORDER BY kind, device`)).rows;
  const hb = (await pool.query(`SELECT value, updated_at FROM settings WHERE key='ingest_heartbeat'`)).rows[0];
  return { feeds, incidents, match_names: Object.fromEntries(names.map((n) => [n.id, `${n.home_he} – ${n.away_he}`])), latency: lat, ingest: hb ? { ...hb.value, updated_at: hb.updated_at, alive: Date.now() - new Date(hb.updated_at) < 15000 } : null, mode: config.mode, providers: config.providers };
});
A.get('/admin-api/mapping', async (ctx) => { staff(ctx); return MAP.mappingQueue(); });
A.post('/admin-api/mapping/:id', async (ctx) => MAP.resolveMapping(owner(ctx), Number(ctx.params.id), ctx.body, ctx.ip));
A.get('/admin-api/live', async (ctx) => { staff(ctx); return CAT.matchesList({ live: true }); });
A.get('/admin-api/match/:id', async (ctx) => { staff(ctx); return CAT.matchDetail(Number(ctx.params.id)); });

// --- ספק הדגמה ---
A.post('/admin-api/demo/:cmd', async (ctx) => {
  const u = owner(ctx);
  if (config.mode !== 'demo') throw forbidden('ספק ההדגמה זמין רק בסביבת הדגמה');
  const cmd = String(ctx.params.cmd);
  const r = (await pool.query(`INSERT INTO commands(target, cmd, args, actor_id) VALUES ('ingest',$1,$2,$3) RETURNING id`, [cmd, ctx.body || {}, u.id])).rows[0];
  await publish({ t: 'command', id: r.id });
  await audit(null, { actor: u, action: `ספק הדגמה: ${cmd}`, after: ctx.body || {}, ip: ctx.ip });
  for (let i = 0; i < 40; i++) {
    const row = (await pool.query('SELECT result FROM commands WHERE id=$1', [r.id])).rows[0];
    if (row?.result) return { id: r.id, result: row.result };
    await new Promise((res) => setTimeout(res, 75));
  }
  return { id: r.id, result: { pending: true, note: 'שירות הקליטה לא ענה — ודא שהוא פועל' } };
});

// --- יומן ביקורת ---
A.get('/admin-api/audit', async (ctx) => {
  const u = staff(ctx); const q = qs(ctx.url);
  const scope = await U.subtreeIds(u);
  const rows = (await pool.query(
    `SELECT * FROM audit_log WHERE ($1::bigint[] IS NULL OR actor_id = ANY($1) OR target_id = ANY($1)) AND ($2::bigint IS NULL OR target_id=$2 OR actor_id=$2)
     ORDER BY id DESC LIMIT ${Math.min(1000, Number(q.limit) || 300)}`, [scope, q.user_id ? Number(q.user_id) : null])).rows;
  if (q.user_id) await U.assertInScope(u, Number(q.user_id));
  return rows;
});

// --- ציות והגדרות ---
A.get('/admin-api/compliance', async (ctx) => { staff(ctx); return COMP.complianceStatus(); });
A.patch('/admin-api/compliance/:key', async (ctx) => COMP.updateComplianceItem(owner(ctx), ctx.params.key, ctx.body, ctx.ip));
A.get('/admin-api/settings', async (ctx) => { owner(ctx); return { betting: await T.bettingRules(), support: await getSetting('support'), rg: await getSetting('rg'), brand: await getSetting('brand') }; });
A.put('/admin-api/settings/:key', async (ctx) => {
  const u = owner(ctx); const key = ctx.params.key;
  if (!['betting', 'support', 'rg', 'brand'].includes(key)) throw bad('הגדרה לא קיימת');
  const before = await getSetting(key);
  await setSetting(key, ctx.body);
  await audit(null, { actor: u, action: `הגדרות: ${key}`, before, after: ctx.body, ip: ctx.ip });
  return { ok: true };
});


// ---- בדיקת זמנים: שחקן ----
P.get('/api/terms', async () => (await pool.query(`SELECT version, effective_from, window_ms, summary_he, body_he FROM terms_versions ORDER BY effective_from DESC LIMIT 1`)).rows[0]);
P.get('/api/selections/:id/events', async (ctx) => {
  const u = S.requireUser(ctx);
  const own = (await pool.query(`SELECT 1 FROM ticket_selections ts JOIN tickets t ON t.id=ts.ticket_id WHERE ts.id=$1 AND t.user_id=$2`, [Number(ctx.params.id), u.id])).rowCount;
  if (!own) throw notFound('הבחירה לא נמצאה');
  return relevantEvents(Number(ctx.params.id));
});
P.post('/api/reviews', async (ctx) => RV.openReview(S.requireUser(ctx), ctx.body, ctx.ip));
P.get('/api/reviews', async (ctx) => RV.listReviews(S.requireUser(ctx), {}));
P.get('/api/reviews/:id', async (ctx) => RV.getReview(S.requireUser(ctx), ctx.params.id));
P.post('/api/reviews/:id/appeal', async (ctx) => RV.appeal(S.requireUser(ctx), ctx.params.id, ctx.body, ctx.ip));
P.get('/api/notifications', async (ctx) => NT.listNotifications(S.requireUser(ctx).id));
P.post('/api/notifications/read', async (ctx) => { await NT.markRead(S.requireUser(ctx).id, ctx.body.ids); return { ok: true }; });
P.get('/api/requests/:idem', async (ctx) => {
  const u = S.requireUser(ctx);
  const r = (await pool.query(`SELECT id, status, received_at, attempts, reject_code, reject_reason, ticket_id FROM ticket_requests WHERE user_id=$1 AND idem_key=$2`, [u.id, ctx.params.idem])).rows[0];
  if (!r) throw notFound(); return r;
});

// ---- בדיקת זמנים: ניהול ----
A.get('/admin-api/reviews', async (ctx) => RV.listReviews(staff(ctx), qs(ctx.url)));
A.get('/admin-api/reviews/counts', async (ctx) => RV.counts(staff(ctx)));
A.get('/admin-api/reviews/report', async (ctx) => { const r = await RV.reviewReport(staff(ctx), qs(ctx.url)); delete r.list; return r; });
A.get('/admin-api/reviews/report.xlsx', async (ctx) => {
  const u = staff(ctx); REP.assertExport(u);
  const q = qs(ctx.url); const r = await RV.reviewReport(u, q);
  const rows = [['פנייה', 'טופס', 'סטטוס', 'החלטה', 'שחקן', 'סוכן', 'אדמין', 'משחק', 'ליגה', 'בחירה', 'אירוע', 'נפתח', 'השפעה כספית (₪)']];
  for (const x of r.list) rows.push([x.ref, x.ticket_ref, x.status_he, x.decision_he || '', x.player, x.agent || '', x.admin || '', x.match, x.league, x.label_he, x.event_text || '', new Date(x.created_at).toISOString(), Number(x.money_delta) / 100]);
  rows.push([]); rows.push(['סיכום לפי ' + r.group, 'סה״כ', 'נשארו בתוקף', 'נפסלו', 'ללא ראיה מספקת', 'פתוחות', 'ערעורים', 'זיכויים', 'סכום (₪)']);
  for (const g of r.rows) rows.push([g.key, g.total, g.kept, g.voided, g.no_data, g.open, g.appeals, g.credits, g.money / 100]);
  await audit(null, { actor: u, action: 'ייצוא דוח בקשות בדיקה (Excel)', after: q, ip: ctx.ip });
  ctx.raw = { body: toXlsx(rows, 'בקשות בדיקה'), headers: { 'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'Content-Disposition': 'attachment; filename="timing-reviews.xlsx"' } };
});
A.post('/admin-api/reviews', async (ctx) => RV.openReview(staff(ctx), ctx.body, ctx.ip));
A.get('/admin-api/reviews/:id', async (ctx) => {
  const u = staff(ctx); const r = await RV.getReview(u, ctx.params.id);
  if (r.view === 'staff' && r.status === 'received' && (u.role === 'owner' || u.perms?.timing_check)) { await RV.staffAction(u, r.id, { action: 'take', version: r.version }, ctx.ip).catch(() => {}); return RV.getReview(u, ctx.params.id); }
  return r;
});
A.get('/admin-api/reviews/:id/preview', async (ctx) => RV.previewDecision(staff(ctx), ctx.params.id, qs(ctx.url).decision));
A.post('/admin-api/reviews/:id/action', async (ctx) => RV.staffAction(staff(ctx), ctx.params.id, ctx.body, ctx.ip));
A.post('/admin-api/reviews/:id/decide', async (ctx) => RV.decide(staff(ctx), ctx.params.id, ctx.body, ctx.ip));
A.post('/admin-api/reviews/:id/appeal', async (ctx) => RV.appeal(staff(ctx), ctx.params.id, ctx.body, ctx.ip));
A.get('/admin-api/reviews/:id/print', async (ctx) => {
  const u = staff(ctx); const r = await RV.getReview(u, ctx.params.id);
  await audit(null, { actor: u, action: 'ייצוא בדיקה ל-PDF', after: { ref: r.ref }, ip: ctx.ip });
  ctx.raw = { body: printHtml(r, u), headers: { 'Content-Type': 'text/html; charset=utf-8' } };
});
A.get('/admin-api/selections/:id/events', async (ctx) => {
  const u = staff(ctx);
  const sel = (await pool.query(`SELECT t.user_id FROM ticket_selections ts JOIN tickets t ON t.id=ts.ticket_id WHERE ts.id=$1`, [Number(ctx.params.id)])).rows[0];
  if (!sel) throw notFound(); await U.assertInScope(u, sel.user_id);
  return relevantEvents(Number(ctx.params.id));
});
A.get('/admin-api/notifications', async (ctx) => NT.listNotifications(staff(ctx).id));
A.post('/admin-api/notifications/read', async (ctx) => { await NT.markRead(staff(ctx).id, ctx.body.ids); return { ok: true }; });
A.get('/admin-api/health', async (ctx) => { owner(ctx); return HL.liveHealth(); });
A.post('/admin-api/provider/activate', async (ctx) => {
  const u = owner(ctx);
  if (!ctx.body?.confirm) throw bad('יש לאשר שהחיבור הראשון מתחיל את 14 ימי הניסיון');
  if (!config.tifo.apiKey) throw bad('מפתח TIFOSPORTS_API_KEY עדיין לא הוגדר בשרת');
  const prev = (await pool.query(`SELECT value FROM settings WHERE key='tifo_activation'`)).rows[0]?.value;
  if (prev?.activated_at) return prev;
  const v = { activated_at: new Date().toISOString(), by: u.username };
  await pool.query(`INSERT INTO settings(key, value) VALUES ('tifo_activation', $1) ON CONFLICT (key) DO UPDATE SET value=$1, updated_at=now()`, [JSON.stringify(v)]);
  await audit(null, { actor: u, action: 'הפעלת החיבור לספק TifoSports (תחילת תקופת הניסיון)', after: v, ip: ctx.ip });
  return v;
});
A.get('/admin-api/provider', async (ctx) => { const u = staff(ctx); if (u.role === 'agent') throw forbidden('לאדמינים בלבד'); return HL.providerPanel(); });
A.get('/admin-api/health/match/:id', async (ctx) => { owner(ctx); return HL.matchHealth(Number(ctx.params.id)); });
A.patch('/admin-api/sources/:league', async (ctx) => {
  const u = owner(ctx); const id = Number(ctx.params.league);
  const before = (await pool.query('SELECT * FROM competition_sources WHERE league_id=$1', [id])).rows[0];
  const b = ctx.body;
  const allowed = ['demo', 'sportradar_ld', 'sportradar_uof', 'stats_perform', 'genius_sports', 'tifosports'];
  if (b.event_provider && !allowed.includes(b.event_provider)) throw bad('ספק לא מוכר');
  if (b.odds_provider && !allowed.includes(b.odds_provider)) throw bad('ספק לא מוכר');
  const r = (await pool.query(`INSERT INTO competition_sources(league_id, odds_provider, event_provider, time_field, expected_precision, official_data, rights_verified, notes, updated_by, updated_at)
    VALUES ($1, coalesce($2,'sportradar_uof'), coalesce($3,'sportradar_ld'), coalesce($4,'event.time'), coalesce($5,'s'), coalesce($6,false), coalesce($7,false), $8, $9, now())
    ON CONFLICT (league_id) DO UPDATE SET odds_provider=coalesce($2, competition_sources.odds_provider), event_provider=coalesce($3, competition_sources.event_provider),
      time_field=coalesce($4, competition_sources.time_field), expected_precision=coalesce($5, competition_sources.expected_precision), official_data=coalesce($6, competition_sources.official_data),
      rights_verified=coalesce($7, competition_sources.rights_verified), notes=coalesce($8, competition_sources.notes), updated_by=$9, updated_at=now() RETURNING *`,
    [id, b.odds_provider ?? null, b.event_provider ?? null, b.time_field ?? null, b.expected_precision ?? null, b.official_data ?? null, b.rights_verified ?? null, b.notes ?? null, u.id])).rows[0];
  await audit(null, { actor: u, action: 'מקורות מוסמכים לתחרות', target: { name: `league ${id}` }, before, after: r, ip: ctx.ip });
  return r;
});
A.get('/admin-api/region', async (ctx) => { staff(ctx); return { this_region: config.region, authority: (await pool.query('SELECT * FROM region_authority WHERE id=1')).rows[0], drills: (await pool.query('SELECT * FROM drills ORDER BY id DESC LIMIT 20')).rows }; });
A.post('/admin-api/region', async (ctx) => {
  const u = owner(ctx); const target = String(ctx.body.active_region || '').trim();
  if (!target) throw bad('חסר אזור יעד');
  const before = (await pool.query('SELECT * FROM region_authority WHERE id=1')).rows[0];
  // העברת סמכות: epoch עולה — כל אישור טופס בודק את האזור הפעיל בתוך הטרנזקציה
  const r = (await pool.query(`UPDATE region_authority SET active_region=$1, epoch=epoch+1, changed_at=now(), changed_by=$2, note=$3 WHERE id=1 RETURNING *`, [target, u.username, ctx.body.note || null])).rows[0];
  await audit(null, { actor: u, action: 'העברת סמכות אישור טפסים לאזור', before, after: r, ip: ctx.ip });
  return r;
});

function printHtml(r, u) {
  const e = (x) => String(x ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const a = r.analysis || {};
  const tz = 'Asia/Jerusalem';
  const t = (iso) => (iso ? `${new Date(iso).toLocaleString('he-IL', { timeZone: tz, hour12: false })}.${String(new Date(iso).getMilliseconds()).padStart(3, '0')} (שעון ישראל) · ${new Date(iso).toISOString()} UTC` : '—');
  return `<!doctype html><html lang="he" dir="rtl"><head><meta charset="utf-8"><title>בדיקת זמנים ${e(r.ref)}</title>
<style>body{font-family:Arial,sans-serif;margin:24px;color:#111}h1{font-size:20px}table{border-collapse:collapse;width:100%;font-size:12px}td,th{border:1px solid #bbb;padding:5px;text-align:right;vertical-align:top}.h{background:#eef6f3;border:2px solid #1a9e7a;padding:10px;font-weight:bold;margin:10px 0}.demo{background:#ffe9b3;padding:6px;font-weight:bold}@media print{.np{display:none}}</style></head><body>
${a.demo ? '<div class="demo">נתוני הדגמה — לא משחק חי</div>' : ''}
<button class="np" id="p">הדפסה / שמירה כ-PDF</button>
<h1>בדיקת זמנים ${e(r.ref)} · טופס ${e(r.ticket_ref)}</h1>
<div class="h">${e(a.headline)}</div>
<p>הכרעה לפי כלל הזמן: <b>${e(a.verdict_he)}</b> · תקנון ${e(a.terms_version)} · חלון ${(a.window_ms || 25000) / 1000} שנ׳ · מקור מוסמך לזמן האירוע: ${e(a.event?.source_he)} (דיוק: ${e(a.event?.precision_he)})</p>
<ul>${(a.reasons || []).map((x) => `<li>${e(x)}</li>`).join('')}</ul>
<h2>ציר זמן</h2><table><tr><th>זמן</th><th>אירוע</th></tr>${(a.timeline || []).map((x) => `<tr><td>${x.at ? e(t(x.at)) : 'אין זמן מדויק'}</td><td>${e(x.text)}</td></tr>`).join('')}</table>
<h2>החלטה</h2><p>${r.decision ? `${e(r.decision_he)} · ${e(r.decision_reason)} · על ידי ${e(r.decided_by_name)} (${e(r.decision_level)}) · ${e(t(r.decided_at))} · השפעה כספית ${(Number(r.money_delta) / 100).toFixed(2)} ₪` : 'טרם התקבלה החלטה'}</p>
<h2>יומן הפנייה</h2><table><tr><th>זמן</th><th>מבצע</th><th>פעולה</th><th>פרטים</th><th>נמסר לשחקן</th></tr>${(r.log || []).map((l) => `<tr><td>${e(t(l.at))}</td><td>${e(l.actor_name)} (${e(l.actor_role)})</td><td>${e(l.action)}</td><td>${e(JSON.stringify(l.data))}</td><td>${e(l.message_he || '')}</td></tr>`).join('')}</table>
<p style="font-size:11px">הופק על ידי ${e(u.username)} · ${e(new Date().toISOString())} UTC. שעון הטלפון, שידור הטלוויזיה וזמן הגעת התראה אינם ראיה לזמן האירוע במגרש.</p>
<script src="/print.js"></script></body></html>`;
}

// ===================== הרצה =====================
async function handle(req, res) {
  const surface = surfaceOf(req);
  const url = new URL(req.url, 'http://x');
  const router = surface === 'admin' ? A : P;
  const apiPrefix = surface === 'admin' ? '/admin-api/' : '/api/';
  try {
    if (url.pathname === '/healthz') return send(req, res, 200, { ok: true, mode: config.mode });
    if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/admin-api/')) {
      if (!url.pathname.startsWith(apiPrefix)) throw notFound(); // API של פאנל לא זמין בדומיין השחקנים, ולהפך
      const hit = router.match(req.method, url.pathname);
      if (!hit) throw notFound();
      // הגנת CSRF: כותרת מותאמת שדפדפן זר לא יכול לשלוח בלי אישור CORS
      if (req.method !== 'GET' && req.headers['x-orbet'] !== '1') throw forbidden('בקשה לא מאושרת');
      const token = parseCookies(req.headers.cookie)[COOKIE[surface]];
      const s = await S.sessionFromToken(surface, token);
      const ctx = { req, url, params: hit.params, body: req.method === 'GET' ? {} : await readBody(req), token, user: s?.user || null, session: s?.session || null, ip: ipOf(req), ua: req.headers['user-agent'], surface,
        realUser: s?.realUser || null, impersonation: s?.impersonation || null, impEnded: s?.ended || null };
      // כניסה לחשבון מתוך הניהול: פעולות אישיות חסומות, וכל פעולה אחרת נרשמת עם שתי הזהויות
      IM.assertAllowedWhileActing(ctx);
      const store = ctx.realUser ? { real: ctx.realUser, acting: ctx.user, impId: ctx.session.act_imp_id || ctx.session.imp_id, ip: ctx.ip } : null;
      const out = store ? await IM.actCtx.run(store, () => hit.fn(ctx)) : await hit.fn(ctx);
      if (store && req.method !== 'GET' && !/\/impersonate/.test(url.pathname)) await IM.actCtx.run(store, () => IM.recordAction(ctx)).catch(() => {});
      if (ctx.raw) { res.writeHead(200, { ...SECURITY_HEADERS, 'Cache-Control': 'no-store', ...ctx.raw.headers }); res.end(ctx.raw.body); return; }
      return send(req, res, 200, out ?? { ok: true }, ctx.setCookie ? { 'Set-Cookie': ctx.setCookie } : {});
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') throw notFound();
    const roots = surface === 'admin' ? [path.join(ROOT, 'admin'), path.join(ROOT, 'shared')] : [path.join(ROOT, 'player'), path.join(ROOT, 'shared')];
    if (serveStatic(req, res, roots, url.pathname)) return;
    // ניתוב צד־לקוח: כל נתיב אחר מחזיר את האפליקציה
    if (!path.extname(url.pathname) && serveStatic(req, res, roots, '/index.html')) return;
    throw notFound();
  } catch (e) {
    if (!(e instanceof AppError)) console.error('[api]', req.method, req.url, e);
    const status = e.status || 500;
    send(req, res, status, { error: { code: e.code || 'ERROR', message: e instanceof AppError ? e.message : 'שגיאת שרת. נסה שוב.', ...(e.extra || {}) } });
  }
}

export async function startApi(port = config.port) {
  // עדכון סכמה + אתחול ענפים/ליגות/הגדרות (בטוח להרצה חוזרת; לא דורס הפעלות שבוצעו בניהול)
  const { seed } = await import('../db/seed.js');
  await seed({ quiet: true });
  const server = http.createServer((req, res) => { handle(req, res); });
  server.keepAliveTimeout = 65000;
  const hub = attachWs(server, { surfaceOf, cookieName: (s) => COOKIE[s] });
  (await import('../domain/health.js')).startClockMonitor('api');
  await new Promise((r) => server.listen(port, r));
  console.log(`שרת ה-API פעיל: http://${config.playerHost}:${port}  |  פאנל: http://${config.adminHost}:${port}  |  מצב: ${config.mode === 'demo' ? 'הדגמה' : 'כסף אמיתי'}`);
  return { server, hub };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  startApi().catch((e) => { console.error(e); process.exit(1); });
  process.on('SIGTERM', () => process.exit(0));
}
