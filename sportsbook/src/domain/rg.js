// משחק אחראי, זכאות ומגבלות — נאכף בשרת על כל טופס, הפקדה וכניסה
import { pool, tx } from '../db/pool.js';
import { config } from '../lib/config.js';
import { AppError, bad, forbidden, notFound } from '../lib/errors.js';
import { audit } from './audit.js';
import { publish } from '../db/bus.js';
import { getSetting } from './settings.js';

const PERIOD_SQL = { day: "interval '1 day'", week: "interval '7 days'", month: "interval '30 days'" };
const PERIOD_HE = { day: 'יומית', week: 'שבועית', month: 'חודשית' };
const KIND_HE = { deposit: 'הפקדה', loss: 'הפסד', time: 'זמן משחק' };

export const EXCLUSION_OPTIONS = {
  timeout: [{ key: '1d', he: '24 שעות', ms: 864e5 }, { key: '7d', he: 'שבוע', ms: 7 * 864e5 }, { key: '30d', he: '30 יום', ms: 30 * 864e5 }, { key: '42d', he: '6 שבועות', ms: 42 * 864e5 }],
  self_exclusion: [{ key: '6m', he: 'חצי שנה', ms: 182 * 864e5 }, { key: '1y', he: 'שנה', ms: 365 * 864e5 }, { key: '5y', he: '5 שנים', ms: 5 * 365 * 864e5 }, { key: 'perm', he: 'לצמיתות', ms: null }],
};

export async function activeRestrictions(c, userId) {
  return (await c.query(
    `SELECT * FROM restrictions WHERE user_id=$1 AND lifted_at IS NULL AND starts_at <= now() AND (ends_at IS NULL OR ends_at > now()) ORDER BY id DESC`, [userId])).rows;
}

async function support() {
  return (await getSetting('support')) || { phone: '', email: '', hours: '' };
}

function restrictionError(r, sup) {
  const kindHe = { timeout: 'הפסקה זמנית', self_exclusion: 'הרחקה עצמית', operator_block: 'חסימה על ידי המפעיל' }[r.kind];
  return new AppError(403, 'RESTRICTED', `החשבון מוגבל: ${kindHe}. ${r.reason_he}`, {
    restriction: { kind: r.kind, kind_he: kindHe, reason_he: r.reason_he, starts_at: r.starts_at, ends_at: r.ends_at }, support: sup,
  });
}

// בדיקת זכאות מלאה; זורקת שגיאה עם סיבה ברורה לשחקן
export async function assertEligible(c, user, { forBet = false } = {}) {
  if (user.role !== 'player') throw forbidden('רק שחקן יכול לשלוח טופס');
  const sup = await support();
  if (user.status !== 'active') throw new AppError(403, 'RESTRICTED', 'החשבון מושעה. לפרטים פנה לתמיכה.', { restriction: { kind: 'suspended', kind_he: 'השעיה', reason_he: 'החשבון הושעה על ידי המפעיל', ends_at: null }, support: sup });
  const rs = await activeRestrictions(c, user.id);
  if (rs.length) throw restrictionError(rs[0], sup);

  if (config.mode === 'real') {
    const { complianceStatus } = await import('./compliance.js');
    const cs = await complianceStatus(c);
    if (!cs.ready) throw new AppError(403, 'NOT_LICENSED', 'קבלת הימורים בכסף אמיתי עדיין לא הופעלה במערכת.');
    const p = (await c.query('SELECT * FROM player_profiles WHERE user_id=$1', [user.id])).rows[0];
    if (!p || p.kyc_status !== 'verified') throw new AppError(403, 'KYC_REQUIRED', 'יש להשלים אימות זהות לפני הימור.', { support: sup });
    if (!p.age_verified) throw new AppError(403, 'AGE_REQUIRED', 'יש להשלים אימות גיל לפני הימור.', { support: sup });
    if (p.geo_status !== 'allowed') throw new AppError(403, 'GEO_BLOCKED', 'המיקום שלך מחוץ לאזורי השירות המורשים.', { support: sup });
  }
  if (forBet) {
    const lim = await effectiveLimits(c, user.id);
    const time = lim.find((l) => l.kind === 'time' && l.amount != null);
    if (time) {
      const used = await minutesUsed(c, user.id, time.period);
      if (used >= time.amount) throw new AppError(403, 'TIME_LIMIT', `הגעת למגבלת זמן המשחק ה${PERIOD_HE[time.period]} שהגדרת (${time.amount} דקות).`, { support: sup });
    }
  }
}

// מגבלות בתוקף; שינוי מקל (הגדלה/הסרה) נכנס לתוקף רק אחרי תקופת המתנה
export async function effectiveLimits(c, userId) {
  await c.query(
    `UPDATE rg_limits SET amount = CASE WHEN pending_remove THEN NULL ELSE pending_amount END,
       pending_amount=NULL, pending_from=NULL, pending_remove=false, updated_at=now()
     WHERE user_id=$1 AND pending_from IS NOT NULL AND pending_from <= now()`, [userId]);
  return (await c.query('SELECT * FROM rg_limits WHERE user_id=$1 ORDER BY kind, period', [userId])).rows;
}

export async function setLimit(actor, userId, { kind, period, amount }, ip) {
  if (!KIND_HE[kind] || !PERIOD_SQL[period]) throw bad('סוג מגבלה לא תקין');
  if (Number(actor.id) !== Number(userId)) throw forbidden('רק השחקן עצמו מגדיר את מגבלות המשחק האחראי שלו');
  const val = amount === null || amount === '' || amount === undefined ? null : Math.max(0, Math.floor(Number(amount)));
  const delayH = Number((await getSetting('rg'))?.increase_delay_hours ?? 24);
  return tx(async (c) => {
    const cur = (await c.query('SELECT * FROM rg_limits WHERE user_id=$1 AND kind=$2 AND period=$3 FOR UPDATE', [userId, kind, period])).rows[0];
    const curAmt = cur?.amount ?? null;
    const stricter = val !== null && (curAmt === null || val <= curAmt);
    let res;
    if (stricter) {
      res = (await c.query(
        `INSERT INTO rg_limits(user_id, kind, period, amount) VALUES ($1,$2,$3,$4)
         ON CONFLICT (user_id, kind, period) DO UPDATE SET amount=$4, pending_amount=NULL, pending_from=NULL, pending_remove=false, updated_at=now() RETURNING *`,
        [userId, kind, period, val])).rows[0];
      res.effective = 'מיידית';
    } else {
      res = (await c.query(
        `INSERT INTO rg_limits(user_id, kind, period, amount, pending_amount, pending_from, pending_remove)
         VALUES ($1,$2,$3,$4,$5, now() + ($6 || ' hours')::interval, $7)
         ON CONFLICT (user_id, kind, period) DO UPDATE SET pending_amount=$5, pending_from=now() + ($6 || ' hours')::interval, pending_remove=$7, updated_at=now() RETURNING *`,
        [userId, kind, period, curAmt, val, String(delayH), val === null])).rows[0];
      res.effective = `בעוד ${delayH} שעות`;
    }
    await audit(c, { actor, action: `מגבלת ${KIND_HE[kind]} ${PERIOD_HE[period]}`, target: actor, before: { amount: curAmt }, after: { amount: val, effective: res.effective }, ip });
    return res;
  });
}

async function sumTx(c, userId, types, period) {
  return (await c.query(
    `SELECT coalesce(sum(amount),0)::bigint s FROM transactions WHERE user_id=$1 AND type = ANY($2) AND at > now() - ${PERIOD_SQL[period]}`,
    [userId, types])).rows[0].s;
}

export async function checkDepositAllowed(c, userId, amount) {
  const rs = await activeRestrictions(c, userId);
  if (rs.length) throw restrictionError(rs[0], await support());
  for (const l of await effectiveLimits(c, userId)) {
    if (l.kind !== 'deposit' || l.amount == null) continue;
    const used = await sumTx(c, userId, ['deposit'], l.period);
    if (used + amount > l.amount) throw new AppError(403, 'DEPOSIT_LIMIT', `ההפקדה חורגת ממגבלת ההפקדה ה${PERIOD_HE[l.period]} של השחקן (${(l.amount / 100).toFixed(2)} ₪).`);
  }
}

// הפסד בתקופה = סכומי הימור פחות החזרים, כולל טפסים פתוחים (נחשבים כהפסד אפשרי)
export async function checkLossAllowed(c, userId, stake) {
  for (const l of await effectiveLimits(c, userId)) {
    if (l.kind !== 'loss' || l.amount == null) continue;
    const net = -(await sumTx(c, userId, ['stake', 'payout', 'refund', 'correction'], l.period));
    if (net + stake > l.amount) {
      const left = Math.max(0, l.amount - net);
      throw new AppError(403, 'LOSS_LIMIT', `הטופס חורג ממגבלת ההפסד ה${PERIOD_HE[l.period]} שהגדרת. נותר: ${(left / 100).toFixed(2)} ₪.`);
    }
  }
}

export async function minutesUsed(c, userId, period) {
  const days = { day: 1, week: 7, month: 30 }[period];
  return (await c.query(`SELECT coalesce(sum(minutes),0)::int m FROM play_sessions WHERE user_id=$1 AND day > (now() AT TIME ZONE 'Asia/Jerusalem')::date - $2::int`, [userId, days])).rows[0].m;
}

// דופק פעילות מהממשק (פעם בדקה) — מצטבר לזמן המשחק
export async function tickPlayTime(userId) {
  await pool.query(
    `INSERT INTO play_sessions(user_id, day, minutes, last_tick) VALUES ($1, (now() AT TIME ZONE 'Asia/Jerusalem')::date, 0, now())
     ON CONFLICT (user_id, day) DO UPDATE SET
       minutes = play_sessions.minutes + CASE WHEN play_sessions.last_tick < now() - interval '50 seconds' THEN 1 ELSE 0 END,
       last_tick = CASE WHEN play_sessions.last_tick < now() - interval '50 seconds' THEN now() ELSE play_sessions.last_tick END`, [userId]);
}

export async function selfRestrict(actor, { kind, option }, ip) {
  if (actor.role !== 'player') throw forbidden();
  const opt = EXCLUSION_OPTIONS[kind]?.find((o) => o.key === option);
  if (!opt) throw bad('אפשרות לא תקינה');
  return tx(async (c) => {
    const ends = opt.ms == null ? null : new Date(Date.now() + opt.ms);
    const reason = kind === 'timeout' ? `ביקשת הפסקה זמנית של ${opt.he}` : `ביקשת הרחקה עצמית של ${opt.he}`;
    const r = (await c.query(
      `INSERT INTO restrictions(user_id, kind, reason_he, ends_at, created_by) VALUES ($1,$2,$3,$4,$1) RETURNING *`,
      [actor.id, kind, reason, ends])).rows[0];
    await audit(c, { actor, action: kind === 'timeout' ? 'הפסקה זמנית' : 'הרחקה עצמית', target: actor, after: { ends_at: ends, option: opt.he }, ip });
    // מיד לכל המכשירים: הממשק ננעל, וטופס פתוח יידחה בשרת בכל מקרה
    await publish({ t: 'user_restricted', user_id: actor.id }, c);
    return r;
  });
}

// חסימת מפעיל — מותרת לבעלי הרשאת השעיה; הסרה רק על ידי מי שחסם או מי שמעליו
export async function operatorBlock(actor, userId, { reason_he, days }, ip) {
  const { assertInScope, can } = await import('./users.js');
  if (!can(actor, 'suspend_users')) throw forbidden();
  await assertInScope(actor, userId);
  return tx(async (c) => {
    const target = (await c.query('SELECT * FROM users WHERE id=$1', [userId])).rows[0];
    if (!target || target.role !== 'player') throw notFound();
    const ends = days ? new Date(Date.now() + Number(days) * 864e5) : null;
    const r = (await c.query(`INSERT INTO restrictions(user_id, kind, reason_he, ends_at, created_by) VALUES ($1,'operator_block',$2,$3,$4) RETURNING *`,
      [userId, String(reason_he || 'חסימה על ידי המפעיל').slice(0, 200), ends, actor.id])).rows[0];
    await audit(c, { actor, action: 'חסימת שחקן', target, after: { reason: r.reason_he, ends_at: ends }, ip });
    await publish({ t: 'user_restricted', user_id: userId }, c);
    return r;
  });
}

export async function liftRestriction(actor, restrictionId, ip) {
  const { isInSubtree } = await import('./users.js');
  return tx(async (c) => {
    const r = (await c.query('SELECT * FROM restrictions WHERE id=$1 FOR UPDATE', [restrictionId])).rows[0];
    if (!r) throw notFound();
    if (r.kind !== 'operator_block') {
      // הפסקה זמנית / הרחקה עצמית: לא ניתנות להסרה לפני תום התקופה — לא על ידי סוכן, לא על ידי אדמין
      // נרשם מחוץ לטרנזקציה — כדי שהניסיון יישאר ביומן גם כשהפעולה נדחית
      await audit(null, { actor, action: 'ניסיון הסרת הגבלה (נדחה)', target: { id: r.user_id }, before: { kind: r.kind, ends_at: r.ends_at }, ip });
      throw forbidden('הגבלה שהשחקן ביקש בעצמו לא ניתנת להסרה לפני תום התקופה.');
    }
    const ok = actor.role === 'owner' || Number(actor.id) === Number(r.created_by) || (await isInSubtree(actor.id, r.created_by, c));
    if (!ok) throw forbidden('רק מי שחסם או מי שמעליו יכול להסיר את החסימה');
    await c.query('UPDATE restrictions SET lifted_at=now(), lifted_by=$2 WHERE id=$1', [r.id, actor.id]);
    await audit(c, { actor, action: 'הסרת חסימה', target: { id: r.user_id }, before: { kind: r.kind, reason: r.reason_he }, after: { lifted: true }, ip });
    return { ok: true };
  });
}

export async function rgOverview(userId) {
  const c = pool;
  const limits = await effectiveLimits(c, userId);
  const restrictions = (await c.query('SELECT * FROM restrictions WHERE user_id=$1 ORDER BY id DESC LIMIT 20', [userId])).rows;
  const active = await activeRestrictions(c, userId);
  const sums = {};
  for (const p of ['day', 'week', 'month']) {
    sums[p] = {
      deposits: await sumTx(c, userId, ['deposit'], p),
      net_loss: -(await sumTx(c, userId, ['stake', 'payout', 'refund', 'correction'], p)),
      minutes: await minutesUsed(c, userId, p),
    };
  }
  return { limits, restrictions, active, sums, options: EXCLUSION_OPTIONS, rules: await getSetting('rg') };
}
