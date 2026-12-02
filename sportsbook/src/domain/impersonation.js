// כניסה לחשבון משתמש מתוך פאנל הניהול — גישה זמנית שקשורה להפעלה המאומתת של המנהל.
//
// עקרונות (OWASP: בקרת גישה בצד השרת בכל בקשה):
//  • זהות המנהל המקורי וזהות החשבון הפעיל נשמרות בנפרד. ההפעלה נשארת של המנהל.
//  • בכל בקשה (API, WebSocket, גישה ישירה לכתובת) נבדק מחדש: המנהל פעיל, יש לו הרשאת ״כניסה לחשבונות״,
//    והחשבון הפעיל עדיין מתחתיו בעץ. אם לא — הגישה הזמנית מסתיימת מיד.
//  • מותר רק כלפי מטה בענף: אדמין ראשי — כולם; אדמין משני — כל מי שמתחתיו בכל עומק; סוכן — השחקנים שלו.
//    לא לממונה, לא לחשבון מקביל, לא לענף אחר. שחקן לא נכנס לאף חשבון.
//  • התנתקות המנהל מסיימת כל גישה זמנית שנפתחה ממנה. המשתמש עצמו ממשיך לעבוד בחשבון שלו במקביל.
//  • כל כניסה, יציאה ופעולה בשם החשבון נרשמות ביומן הביקורת עם שתי הזהויות.
import { pool, tx } from '../db/pool.js';
import { config } from '../lib/config.js';
import { randomToken, sha256 } from '../lib/crypto.js';
import { AppError, bad, forbidden, notFound } from '../lib/errors.js';
import { isInSubtree, getUser, ROLE_HE } from './users.js';
import { audit } from './audit.js';

export { actCtx } from '../lib/act-context.js';

const RANK = { owner: 0, admin: 1, agent: 2, player: 3 };
export const mayLoginAs = (u) => !!u && u.role !== 'player' && u.status === 'active' && (u.role === 'owner' || u.perms?.login_as !== false);

// האם real רשאי להיות בחשבון target — נבדק בכניסה ובכל בקשה
export async function assertCanEnter(real, target, c = pool) {
  if (!target) throw notFound('המשתמש לא נמצא');
  if (!real || real.role === 'player') throw forbidden('אין הרשאה לכניסה לחשבונות');
  if (real.status !== 'active') throw forbidden('החשבון שלך מושעה');
  if (!mayLoginAs(real)) throw forbidden('ההרשאה ״כניסה לחשבונות״ לא פעילה אצלך');
  if (Number(target.id) === Number(real.id)) throw bad('זה החשבון שלך');
  if (target.role === 'owner' || RANK[target.role] <= RANK[real.role]) throw forbidden('אפשר להיכנס רק לחשבונות שמתחתיך בעץ');
  if (real.role !== 'owner' && !(await isInSubtree(real.id, target.id, c))) throw forbidden('אפשר להיכנס רק לחשבונות שמתחתיך בעץ');
}

function hostUrl(ctx, which) {
  const env = which === 'player' ? process.env.PLAYER_URL : process.env.ADMIN_URL;
  if (env) return env.replace(/\/$/, '');
  const proto = String(ctx.req.headers['x-forwarded-proto'] || (config.cookieSecure ? 'https' : 'http')).split(',')[0];
  const host = String(ctx.req.headers['x-forwarded-host'] || ctx.req.headers.host || '');
  let h = host;
  if (which === 'player') h = host.startsWith('admin.') ? host.slice(6) : host.replace(/-admin(?=[.-])/, '-player');
  else h = host.includes('-player') ? host.replace(/-player(?=[.-])/, '-admin') : host.startsWith('admin.') ? host : `admin.${host}`;
  return `${proto}://${h}`;
}

function impView(imp, real, acting) {
  return { id: imp?.id ?? null, started_at: imp?.started_at ?? null,
    real: { id: real.id, username: real.username, role: real.role, role_he: ROLE_HE[real.role] },
    acting: { id: acting.id, username: acting.username, display_name: acting.display_name, role: acting.role, role_he: ROLE_HE[acting.role] } };
}

async function endImp(c, impId, reason) {
  if (impId) await c.query(`UPDATE impersonations SET ended_at=now(), end_reason=$2 WHERE id=$1 AND ended_at IS NULL`, [impId, reason]);
}

// ---------- אימות בכל בקשה (נקרא מתוך sessionFromToken) ----------
export async function resolveAdmin(s) {
  if (!s.session.act_user_id) return s;
  const acting = await getUser(s.session.act_user_id);
  try { await assertCanEnter(s.user, acting); }
  catch (e) {
    await stopAdminActing(s.session.token_hash, `הגישה הזמנית הסתיימה: ${e.message}`, s.user);
    return { ...s, session: { ...s.session, act_user_id: null }, ended: e.message };
  }
  const imp = (await pool.query('SELECT * FROM impersonations WHERE id=$1', [s.session.act_imp_id])).rows[0];
  return { session: s.session, user: acting, realUser: s.user, impersonation: impView(imp, s.user, acting) };
}

export async function resolvePlayer(s) {
  if (!s.session.impersonator_id) return s;
  const real = await getUser(s.session.impersonator_id);
  const parent = (await pool.query(`SELECT * FROM sessions WHERE token_hash=$1 AND surface='admin' AND mfa_ok AND expires_at > now()`, [s.session.parent_session])).rows[0];
  let why = !parent ? 'המנהל התנתק או שההפעלה שלו פגה' : null;
  if (!why) { try { await assertCanEnter(real, s.user); } catch (e) { why = e.message; } }
  if (why) {
    await tx(async (c) => { await endImp(c, s.session.imp_id, `הגישה הזמנית הסתיימה: ${why}`); await c.query('DELETE FROM sessions WHERE token_hash=$1', [s.session.token_hash]); });
    await audit(null, { actor: real, action: 'גישה זמנית לחשבון הסתיימה', target: s.user, after: { reason: why, imp_id: s.session.imp_id } });
    return null;
  }
  const imp = (await pool.query('SELECT * FROM impersonations WHERE id=$1', [s.session.imp_id])).rows[0];
  return { session: s.session, user: s.user, realUser: real, impersonation: impView(imp, real, s.user) };
}

async function stopAdminActing(tokenHash, reason, real) {
  const sess = (await pool.query('SELECT act_user_id, act_imp_id FROM sessions WHERE token_hash=$1', [tokenHash])).rows[0];
  await tx(async (c) => {
    await endImp(c, sess?.act_imp_id, reason);
    await c.query('UPDATE sessions SET act_user_id=NULL, act_imp_id=NULL WHERE token_hash=$1', [tokenHash]);
  });
  if (sess?.act_user_id) await audit(null, { actor: real, action: 'יציאה מחשבון', target: await getUser(sess.act_user_id), after: { reason, imp_id: sess.act_imp_id } });
}

// ---------- כניסה ----------
export async function enter(ctx, targetId) {
  const real = ctx.realUser || ctx.user;
  const target = await getUser(Number(targetId));
  await assertCanEnter(real, target);
  const tokenHash = ctx.session.token_hash;
  const via = ctx.realUser ? ctx.user : null;
  // קישורי כניסה קודמים מאותה הפעלה שלא מומשו — נסגרים
  await pool.query(`UPDATE impersonations i SET ended_at=now(), end_reason='קישור הכניסה לא מומש' WHERE admin_session=$1 AND surface='player' AND ended_at IS NULL
    AND NOT EXISTS (SELECT 1 FROM sessions x WHERE x.imp_id=i.id)`, [tokenHash]);
  if (target.role === 'player') {
    // אתר השחקנים בדומיין נפרד: קוד חד־פעמי ל־60 שניות, נמסר בחלק ה־# של הכתובת (לא נשלח לשרת ולא נרשם בלוגים)
    const token = randomToken();
    await tx(async (c) => {
      const imp = (await c.query(`INSERT INTO impersonations(real_user_id, target_id, via_id, surface, admin_session, ip) VALUES ($1,$2,$3,'player',$4,$5) RETURNING id`,
        [real.id, target.id, via?.id || null, tokenHash, ctx.ip])).rows[0];
      await c.query(`INSERT INTO impersonation_tokens(token_hash, imp_id, expires_at) VALUES ($1,$2, now() + interval '60 seconds')`, [sha256(token), imp.id]);
    });
    await audit(null, { actor: real, action: 'כניסה לחשבון שחקן', target, after: { via: via?.username || null } });
    return { surface: 'player', redirect: `${hostUrl(ctx, 'player')}/#imp=${token}` };
  }
  const prev = ctx.session.act_imp_id;
  const imp = await tx(async (c) => {
    await endImp(c, prev, `מעבר לחשבון ${target.username}`);
    const row = (await c.query(`INSERT INTO impersonations(real_user_id, target_id, via_id, surface, admin_session, ip) VALUES ($1,$2,$3,'admin',$4,$5) RETURNING *`,
      [real.id, target.id, via?.id || null, tokenHash, ctx.ip])).rows[0];
    await c.query('UPDATE sessions SET act_user_id=$2, act_imp_id=$3 WHERE token_hash=$1', [tokenHash, target.id, row.id]);
    return row;
  });
  await audit(null, { actor: real, action: 'כניסה לחשבון', target, after: { role: target.role, via: via?.username || null, imp_id: imp.id } });
  return { surface: 'admin', impersonation: impView(imp, real, target) };
}

// ---------- חזרה לחשבון המקורי (מהפאנל) ----------
export async function exitAdmin(ctx) {
  const real = ctx.realUser || ctx.user;
  await pool.query(`UPDATE impersonations i SET ended_at=now(), end_reason='קישור הכניסה לא מומש' WHERE admin_session=$1 AND surface='player' AND ended_at IS NULL
    AND NOT EXISTS (SELECT 1 FROM sessions x WHERE x.imp_id=i.id)`, [ctx.session.token_hash]);
  if (ctx.session.act_user_id) await stopAdminActing(ctx.session.token_hash, 'חזרה לחשבון שלי', real);
  await endPlayerChildren(ctx.session.token_hash, 'חזרה לחשבון שלי');
  return { ok: true };
}

async function endPlayerChildren(adminTokenHash, reason) {
  await tx(async (c) => {
    const kids = (await c.query(`DELETE FROM sessions WHERE parent_session=$1 RETURNING imp_id`, [adminTokenHash])).rows;
    for (const k of kids) await endImp(c, k.imp_id, reason);
    await c.query(`UPDATE impersonations SET ended_at=now(), end_reason=$2 WHERE admin_session=$1 AND ended_at IS NULL AND surface='player'`, [adminTokenHash, reason]);
  });
}

// התנתקות המנהל: כל גישה זמנית שנפתחה מההפעלה הזו מסתיימת
export async function onAdminLogout(tokenHash) {
  await endPlayerChildren(tokenHash, 'המנהל התנתק');
  await pool.query(`UPDATE impersonations SET ended_at=now(), end_reason='המנהל התנתק' WHERE admin_session=$1 AND ended_at IS NULL`, [tokenHash]);
}

// ---------- אתר השחקנים ----------
export async function redeem(ctx, token) {
  const row = (await pool.query(
    `SELECT it.*, i.real_user_id, i.target_id, i.admin_session, i.id imp FROM impersonation_tokens it JOIN impersonations i ON i.id=it.imp_id WHERE it.token_hash=$1`, [sha256(String(token || ''))])).rows[0];
  if (!row || row.used_at || new Date(row.expires_at) < new Date()) throw new AppError(401, 'IMP_TOKEN', 'קישור הכניסה פג תוקף או כבר נוצל. חזרו לפאנל ולחצו שוב על החץ.');
  const parent = (await pool.query(`SELECT * FROM sessions WHERE token_hash=$1 AND surface='admin' AND mfa_ok AND expires_at > now()`, [row.admin_session])).rows[0];
  if (!parent) throw new AppError(401, 'IMP_PARENT', 'ההפעלה של המנהל הסתיימה');
  const real = await getUser(row.real_user_id), target = await getUser(row.target_id);
  await assertCanEnter(real, target);
  const tok = randomToken();
  const used = await pool.query(`UPDATE impersonation_tokens SET used_at=now() WHERE token_hash=$1 AND used_at IS NULL RETURNING 1`, [row.token_hash]);
  if (!used.rowCount) throw new AppError(401, 'IMP_TOKEN', 'קישור הכניסה כבר נוצל');
  const hours = Math.max(0.1, Math.min(2, (new Date(parent.expires_at) - Date.now()) / 3600e3));
  await pool.query(
    `INSERT INTO sessions(token_hash, user_id, surface, mfa_ok, expires_at, user_agent, ip, impersonator_id, parent_session, imp_id)
     VALUES ($1,$2,'player',true, now() + ($3 || ' hours')::interval, $4,$5,$6,$7,$8)`,
    [sha256(tok), target.id, String(hours), String(ctx.ua || '').slice(0, 200), ctx.ip, real.id, row.admin_session, row.imp]);
  return { token: tok, maxAge: Math.floor(hours * 3600), user: target };
}

export async function exitPlayer(ctx) {
  const s = ctx.session;
  // חזרה לחשבון המקורי: גם מעבר מקונן (אדמין ← סוכן ← שחקן) חוזר ישר לחשבון המנהל
  await tx(async (c) => {
    await endImp(c, s.imp_id, 'חזרה לחשבון שלי');
    await c.query('DELETE FROM sessions WHERE token_hash=$1', [s.token_hash]);
  });
  const parent = (await pool.query('SELECT * FROM sessions WHERE token_hash=$1', [s.parent_session])).rows[0];
  if (parent?.act_user_id) await stopAdminActing(parent.token_hash, 'חזרה לחשבון שלי', ctx.realUser);
  await audit(null, { actor: ctx.realUser, action: 'יציאה מחשבון שחקן', target: ctx.user, after: { imp_id: s.imp_id } });
  return { redirect: `${hostUrl(ctx, 'admin')}/#/back` };
}

// פעולה שבוצעה בשם החשבון — נספרת ונרשמת
export async function recordAction(ctx) {
  if (!ctx.realUser) return;
  const impId = ctx.session.act_imp_id || ctx.session.imp_id;
  await pool.query('UPDATE impersonations SET actions=actions+1 WHERE id=$1', [impId]).catch(() => {});
  const body = { ...(ctx.body || {}) };
  for (const k of Object.keys(body)) if (/pass|secret|token|code/i.test(k)) body[k] = '***';
  await audit(null, { actor: ctx.user, action: `פעולה בשם החשבון: ${ctx.req.method} ${ctx.url.pathname}`, target: ctx.user, after: body });
}

// פעולות שלא מבצעים בשם משתמש אחר: פרטי כניסה והחלטות משחק אחראי אישיות
export function assertAllowedWhileActing(ctx) {
  if (!ctx.realUser) return;
  const p = ctx.url.pathname, m = ctx.req.method;
  const self = ctx.params?.id && Number(ctx.params.id) === Number(ctx.user.id);
  if ((p.startsWith('/api/rg/') && m !== 'GET') || /totp|password/i.test(p) || (self && m === 'PATCH' && p.startsWith('/admin-api/users/')))
    throw forbidden('הפעולה הזו שמורה לבעל החשבון עצמו ואינה זמינה בכניסה מתוך הניהול');
}
