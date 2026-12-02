// היררכיה: אדמין ראשי ← אדמין משני ← סוכן שטח ← שחקן
// כל בדיקת הרשאה מתבצעת כאן, בשרת, ולא בממשק.
import { pool, tx } from '../db/pool.js';
import { hashPassword } from '../lib/crypto.js';
import { forbidden, notFound, bad, conflict } from '../lib/errors.js';
import { config } from '../lib/config.js';
import { audit, diff } from './audit.js';
import { publish } from '../db/bus.js';

export const ROLE_HE = { owner: 'אדמין ראשי', admin: 'אדמין משני', agent: 'סוכן שטח', player: 'שחקן' };
export const CHILD_ROLE = { owner: 'admin', admin: 'agent', agent: 'player' };

// הרשאות ומגבלות שהאדמין הראשי קובע לאדמין משני, והאדמין המשני לסוכן (לא מעבר למה שיש לו)
export const PERM_DEFS = {
  admin: {
    create_agents: { he: 'פתיחת סוכנים', type: 'bool', def: true },
    max_agents: { he: 'מספר סוכנים מרבי', type: 'int', def: 20 },
    create_players: { he: 'אישור לסוכנים לפתוח שחקנים', type: 'bool', def: true },
    view_pii: { he: 'צפייה בפרטי זיהוי', type: 'bool', def: false },
    adjust_balance: { he: 'טעינת יתרת בדיקה', type: 'bool', def: true },
    max_adjust_day: { he: 'סכום טעינה יומי מרבי (₪)', type: 'money', def: 5000 },
    suspend_users: { he: 'השעיית משתמשים', type: 'bool', def: true },
    export_reports: { he: 'ייצוא דוחות', type: 'bool', def: true },
    timing_check: { he: 'בדיקת זמנים והמלצה', type: 'bool', def: true },
    decide_reviews: { he: 'הכרעה בבקשות בדיקה (הרשאת הכרעה)', type: 'bool', def: false },
    login_as: { he: 'כניסה לחשבונות שמתחת (חץ ליד ״פרטים״)', type: 'bool', def: true },
  },
  agent: {
    create_players: { he: 'פתיחת שחקנים', type: 'bool', def: false },
    max_players: { he: 'מספר שחקנים מרבי', type: 'int', def: 50 },
    view_pii: { he: 'צפייה בפרטי זיהוי', type: 'bool', def: false },
    adjust_balance: { he: 'טעינת יתרת בדיקה', type: 'bool', def: false },
    max_adjust_day: { he: 'סכום טעינה יומי מרבי (₪)', type: 'money', def: 1000 },
    suspend_users: { he: 'השעיית שחקנים', type: 'bool', def: false },
    export_reports: { he: 'ייצוא דוחות', type: 'bool', def: false },
    open_reviews: { he: 'פתיחת בקשת בדיקה בשם שחקן', type: 'bool', def: true },
    login_as: { he: 'כניסה לחשבונות השחקנים שלו', type: 'bool', def: true },
  },
};

export function defaultPerms(role) {
  const d = PERM_DEFS[role] || {};
  return Object.fromEntries(Object.entries(d).map(([k, v]) => [k, v.type === 'money' ? v.def * 100 : v.def]));
}

export function can(actor, perm) {
  if (!actor) return false;
  if (actor.role === 'owner') return true;
  return !!actor.perms?.[perm];
}

// מנרמל הרשאות שנשלחו ומגביל אותן להרשאות של מי שמעניק
export function clampPerms(granter, role, perms) {
  const defs = PERM_DEFS[role] || {};
  const out = {};
  for (const [k, d] of Object.entries(defs)) {
    let v = perms?.[k];
    if (v === undefined) v = d.type === 'money' ? d.def * 100 : d.def;
    if (d.type === 'bool') v = !!v;
    else v = Math.max(0, Math.floor(Number(v) || 0));
    if (granter.role !== 'owner') {
      const gv = granter.perms?.[k];
      // מגבילים רק הרשאה שקיימת גם בדרגה של המעניק (הרשאה ייחודית לסוכן — למשל פתיחת בקשה בשם שחקן — לא נחסמת)
      if (d.type === 'bool') { if (PERM_DEFS[granter.role]?.[k] && !gv) v = false; }
      else if (gv !== undefined) v = Math.min(v, Number(gv));
    }
    out[k] = v;
  }
  return out;
}

export async function getUser(id, c = pool) {
  return (await c.query('SELECT * FROM users WHERE id=$1', [id])).rows[0];
}

// האם ancestorId נמצא מעל userId בעץ (או שווה לו)
export async function isInSubtree(ancestorId, userId, c = pool) {
  const r = await c.query(
    `WITH RECURSIVE up AS (SELECT id, parent_id FROM users WHERE id=$2
       UNION ALL SELECT u.id, u.parent_id FROM users u JOIN up ON u.id = up.parent_id)
     SELECT 1 FROM up WHERE id=$1 LIMIT 1`, [ancestorId, userId]);
  return r.rowCount > 0;
}

export async function assertInScope(actor, targetId, c = pool) {
  if (!actor) throw forbidden();
  if (actor.role === 'owner') return;
  if (Number(actor.id) === Number(targetId)) return;
  if (actor.role === 'player') throw forbidden();
  if (!(await isInSubtree(actor.id, targetId, c))) throw forbidden('המשתמש הזה לא נמצא תחת הניהול שלך');
}

// מזהי כל המשתמשים בעץ של המבצע (כולל עצמו)
export const SUBTREE_SQL = `WITH RECURSIVE tree AS (SELECT id FROM users WHERE id=$1
  UNION ALL SELECT u.id FROM users u JOIN tree t ON u.parent_id = t.id) SELECT id FROM tree`;

export async function subtreeIds(actor, c = pool) {
  if (actor.role === 'owner') return null; // הכול
  return (await c.query(SUBTREE_SQL, [actor.id])).rows.map((r) => Number(r.id));
}

export function publicUser(u) {
  if (!u) return null;
  return { id: u.id, role: u.role, role_he: ROLE_HE[u.role], parent_id: u.parent_id, username: u.username,
    display_name: u.display_name, status: u.status, perms: u.perms, balance: u.balance, is_test: u.is_test,
    totp_enabled: u.totp_enabled, created_at: u.created_at };
}

export async function createUser(actor, input, ip) {
  const role = input.role;
  if (!['admin', 'agent', 'player'].includes(role)) throw bad('תפקיד לא תקין');
  const username = String(input.username || '').trim();
  if (!/^[\p{L}\p{N}_.-]{3,32}$/u.test(username)) throw bad('שם משתמש: 3–32 תווים, אותיות, ספרות, נקודה, קו או קו תחתון');
  if (String(input.password || '').length < 8) throw bad('סיסמה: לפחות 8 תווים');

  return tx(async (c) => {
    // ההורה: ברירת מחדל — המבצע עצמו
    const parentId = Number(input.parent_id || actor.id);
    const parent = await getUser(parentId, c);
    if (!parent) throw notFound('המשתמש המנהל לא נמצא');
    await assertInScope(actor, parent.id, c);
    if (CHILD_ROLE[parent.role] !== role) throw bad(`תחת ${ROLE_HE[parent.role]} אפשר לפתוח רק ${ROLE_HE[CHILD_ROLE[parent.role]] || '—'}`);

    // הרשאת הפתיחה
    if (actor.role !== 'owner') {
      if (role === 'admin') throw forbidden('רק האדמין הראשי פותח אדמינים משניים');
      if (role === 'agent' && !can(actor, 'create_agents')) throw forbidden('אין לך הרשאה לפתוח סוכנים');
      if (role === 'player') {
        // סוכן: צריך create_players; אדמין משני: צריך create_players ברמתו
        if (!can(actor, 'create_players')) throw forbidden('אין לך הרשאה לפתוח שחקנים');
      }
    }
    // מכסות
    const cnt = (await c.query('SELECT count(*)::int n FROM users WHERE parent_id=$1', [parent.id])).rows[0].n;
    if (role === 'agent' && parent.role === 'admin' && parent.perms?.max_agents != null && cnt >= parent.perms.max_agents) throw forbidden('הגעת למספר הסוכנים המרבי שהוגדר לך');
    if (role === 'player' && parent.perms?.max_players != null && cnt >= parent.perms.max_players) throw forbidden('הגעת למספר השחקנים המרבי שהוגדר לסוכן');

    const exists = await c.query('SELECT 1 FROM users WHERE lower(username)=lower($1)', [username]);
    if (exists.rowCount) throw conflict('שם המשתמש תפוס');

    const granter = actor.role === 'owner' ? actor : parent; // מגבלות לפי מי שמעליו
    const perms = role === 'player' ? {} : clampPerms(granter.role === 'owner' ? actor : granter, role, input.perms);
    const isTest = config.mode === 'demo';
    const u = (await c.query(
      `INSERT INTO users(role, parent_id, username, display_name, pass_hash, perms, is_test, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`,
      [role, parent.id, username, String(input.display_name || username).slice(0, 60), hashPassword(input.password), perms, isTest, actor.id])).rows[0];

    if (role === 'player') {
      const p = input.profile || {};
      // במצב הדגמה — זהות ״הדגמה״. במצב אמיתי — ממתין לאימות אצל ספק האימות, וההימור חסום עד אז.
      await c.query(
        `INSERT INTO player_profiles(user_id, full_name, id_number, birth_date, phone, email, country, kyc_status, age_verified)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
        [u.id, p.full_name || null, p.id_number || null, p.birth_date || null, p.phone || null, p.email || null,
         p.country || null, isTest ? 'demo' : 'pending', isTest]);
    }
    await audit(c, { actor, action: `פתיחת ${ROLE_HE[role]}`, target: u, after: { username, role, parent: parent.username, perms }, ip });
    return publicUser(u);
  });
}

export async function updateUser(actor, targetId, patch, ip) {
  return tx(async (c) => {
    const t = (await c.query('SELECT * FROM users WHERE id=$1 FOR UPDATE', [targetId])).rows[0];
    if (!t) throw notFound();
    if (Number(t.id) === Number(actor.id)) throw forbidden('אי אפשר לשנות את ההרשאות או הסטטוס של עצמך');
    await assertInScope(actor, t.id, c);
    const before = { status: t.status, perms: t.perms, display_name: t.display_name };
    const after = { ...before };
    if (patch.status !== undefined) {
      if (!['active', 'suspended'].includes(patch.status)) throw bad('סטטוס לא תקין');
      if (!can(actor, 'suspend_users')) throw forbidden('אין לך הרשאה להשעות משתמשים');
      after.status = patch.status;
    }
    if (patch.perms !== undefined) {
      if (t.role === 'player') throw bad('לשחקן אין הרשאות ניהול');
      if (actor.role === 'agent') throw forbidden();
      const parent = await getUser(t.parent_id, c);
      after.perms = clampPerms(actor.role === 'owner' ? actor : parent, t.role, { ...t.perms, ...patch.perms });
    }
    if (patch.display_name !== undefined) after.display_name = String(patch.display_name).slice(0, 60);
    if (patch.password) {
      if (String(patch.password).length < 8) throw bad('סיסמה: לפחות 8 תווים');
      await c.query('UPDATE users SET pass_hash=$2 WHERE id=$1', [t.id, hashPassword(patch.password)]);
      await c.query('DELETE FROM sessions WHERE user_id=$1', [t.id]);
    }
    await c.query('UPDATE users SET status=$2, perms=$3, display_name=$4 WHERE id=$1', [t.id, after.status, after.perms, after.display_name]);
    if (after.status === 'suspended' && before.status !== 'suspended') {
      // השעיה חלה מיד על כל המכשירים
      await publish({ t: 'user_restricted', user_id: t.id }, c);
    }
    const d = diff(before, after);
    if (patch.password) { d.before.password = '***'; d.after.password = 'שונתה'; }
    await audit(c, { actor, action: 'עדכון משתמש', target: t, before: d.before, after: d.after, ip });
    return publicUser({ ...t, ...after });
  });
}

// טעינת יתרה — במצב הדגמה בלבד (יתרות בדיקה). במצב אמיתי הפקדות מגיעות רק מספק התשלום.
export async function adjustBalance(actor, playerId, amountAgorot, note, ip) {
  if (config.mode !== 'demo') throw forbidden('במצב כסף אמיתי הפקדות מתבצעות רק דרך ספק התשלום המאושר');
  const amount = Math.trunc(Number(amountAgorot));
  if (!amount) throw bad('סכום לא תקין');
  if (!can(actor, 'adjust_balance')) throw forbidden('אין לך הרשאה לטעון יתרה');
  const { checkDepositAllowed } = await import('./rg.js');
  return tx(async (c) => {
    const p = (await c.query('SELECT * FROM users WHERE id=$1 FOR UPDATE', [playerId])).rows[0];
    if (!p || p.role !== 'player') throw notFound('השחקן לא נמצא');
    await assertInScope(actor, p.id, c);
    if (actor.role !== 'owner') {
      const used = (await c.query(
        `SELECT coalesce(sum(abs(amount)),0)::bigint s FROM transactions WHERE actor_id=$1 AND type IN ('deposit','adjustment') AND at > now() - interval '1 day'`, [actor.id])).rows[0].s;
      if (used + Math.abs(amount) > Number(actor.perms?.max_adjust_day || 0)) throw forbidden('חריגה מסכום הטעינה היומי שהוגדר לך');
    }
    if (amount > 0) await checkDepositAllowed(c, p.id, amount); // מגבלת הפקדה של השחקן והרחקה — גם סוכן לא עוקף
    if (amount < 0 && p.balance + amount < 0) throw bad('אין מספיק יתרה');
    const bal = p.balance + amount;
    await c.query('UPDATE users SET balance=$2 WHERE id=$1', [p.id, bal]);
    const t = (await c.query(
      `INSERT INTO transactions(user_id, type, amount, balance_after, actor_id, note) VALUES ($1,$2,$3,$4,$5,$6) RETURNING *`,
      [p.id, amount > 0 ? 'deposit' : 'withdrawal', amount, bal, actor.id, note || 'יתרת בדיקה'])).rows[0];
    await audit(c, { actor, action: amount > 0 ? 'טעינת יתרת בדיקה' : 'משיכת יתרת בדיקה', target: p, before: { balance: p.balance }, after: { balance: bal }, ip });
    await publish({ t: 'balance', user_id: p.id, balance: bal }, c);
    return t;
  });
}

// גישה לפרטי זיהוי לפי תפקיד
export async function getProfile(actor, userId) {
  await assertInScope(actor, userId);
  const p = (await pool.query('SELECT * FROM player_profiles WHERE user_id=$1', [userId])).rows[0];
  if (!p) return null;
  const full = can(actor, 'view_pii') || Number(actor.id) === Number(userId);
  const mask = (s) => (s ? String(s).slice(0, 1) + '•••' + String(s).slice(-2) : null);
  return {
    user_id: p.user_id, kyc_status: p.kyc_status, age_verified: p.age_verified, geo_status: p.geo_status, country: p.country,
    full_name: full ? p.full_name : mask(p.full_name), id_number: full ? p.id_number : mask(p.id_number),
    birth_date: full ? p.birth_date : null, phone: full ? p.phone : mask(p.phone), email: full ? p.email : mask(p.email),
    pii_masked: !full,
  };
}
