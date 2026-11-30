// פניות ״בדיקת זמנים״ וערעורים: פתיחה (שחקן / סוכן בשם שחקן / אדמין), בדיקה, המלצה, הכרעה, ערעור, פתיחה מחדש.
// כל הרשאה נאכפת כאן. הכרעה כספית — בטרנזקציה אחת עם נעילת הפנייה, כך ששני אדמינים לא יפיקו שתי תוצאות.
import crypto from 'node:crypto';
import { pool, tx } from '../db/pool.js';
import { publish } from '../db/bus.js';
import { AppError, bad, forbidden, notFound, conflict } from '../lib/errors.js';
import { assertInScope, isInSubtree, can, SUBTREE_SQL } from './users.js';
import { analyze, relevantEvents } from './timing.js';
import { reconcileWith, computeTicket, assertWriteAuthority, STATUS_HE } from './tickets.js';
import { notify, staffFor } from './notifications.js';
import { audit } from './audit.js';

export const STATUS_STEPS = [
  ['received', 'התקבלה'], ['in_review', 'בבדיקה'], ['awaiting_data', 'ממתינה לאימות נתונים'], ['escalated', 'הועברה לאדמין הראשי'],
  ['decided', 'התקבלה החלטה'], ['appealed', 'הוגש ערעור'], ['closed', 'נסגרה'],
];
const STATUS_HE_R = Object.fromEntries(STATUS_STEPS);
const DECISION_HE = { keep: 'ההימור נשאר בתוקף', void: 'הבחירה נפסלה', no_data: 'אין די נתונים — ההימור נשאר בתוקף' };

const newRef = () => `BD${new Date().toISOString().slice(2, 10).replace(/-/g, '')}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;

async function log(c, reviewId, actor, action, data = {}, { visible = false, message = null } = {}) {
  await c.query(`INSERT INTO review_log(review_id, actor_id, actor_name, actor_role, action, data, visible_to_player, message_he) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
    [reviewId, actor?.id ?? null, actor?.username ?? 'מערכת', actor?.role ?? 'system', action, data, visible, message]);
}

async function signal(c, review, kind) {
  const st = await staffFor(c, review.player_id);
  await publish({ t: 'review', kind, review_id: review.id, ref: review.ref, status: review.status, player_id: review.player_id, staff: [...st.owners, ...st.admins] }, c);
}

function canDecide(actor) { return actor.role === 'owner' || (actor.role === 'admin' && can(actor, 'decide_reviews')); }
function canCheck(actor) { return actor.role === 'owner' || (actor.role === 'admin' && can(actor, 'timing_check')); }

// ---------- פתיחת פנייה ----------
export async function openReview(actor, { selection_id, event_id = null, note = '' }, ip) {
  const selId = Number(selection_id);
  const sel = (await pool.query(`SELECT ts.*, t.user_id, t.ref FROM ticket_selections ts JOIN tickets t ON t.id=ts.ticket_id WHERE ts.id=$1`, [selId])).rows[0];
  if (!sel) throw notFound('הבחירה לא נמצאה');
  let source;
  if (actor.role === 'player') { if (Number(sel.user_id) !== Number(actor.id)) throw notFound('הבחירה לא נמצאה'); source = 'player'; }
  else {
    await assertInScope(actor, sel.user_id);
    if (actor.role === 'agent') { if (!can(actor, 'open_reviews')) throw forbidden('אין לך הרשאה לפתוח בקשת בדיקה'); source = 'agent'; }
    else { if (!canCheck(actor)) throw forbidden('אין לך הרשאת בדיקת זמנים'); source = 'admin'; }
  }
  if (event_id) {
    const evOk = (await pool.query('SELECT 1 FROM match_events WHERE id=$1 AND match_id=$2', [Number(event_id), sel.match_id])).rowCount;
    if (!evOk) throw bad('האירוע לא שייך למשחק של הבחירה');
  }
  return tx(async (c) => {
    // לחיצה חוזרת על אותה בחירה ואותו אירוע — מחזירה את הפנייה הקיימת
    const existing = (await c.query(`SELECT * FROM reviews WHERE selection_id=$1 AND coalesce(event_id,0)=coalesce($2::bigint,0) AND parent_id IS NULL`, [selId, event_id ? Number(event_id) : null])).rows[0];
    if (existing) return { review: existing, existing: true };
    const r = (await c.query(
      `INSERT INTO reviews(ref, ticket_id, selection_id, event_id, player_id, opened_by, source, note) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
       ON CONFLICT DO NOTHING RETURNING *`,
      [newRef(), sel.ticket_id, selId, event_id ? Number(event_id) : null, sel.user_id, actor.id, source, String(note || '').slice(0, 500)])).rows[0];
    if (!r) { const again = (await c.query(`SELECT * FROM reviews WHERE selection_id=$1 AND coalesce(event_id,0)=coalesce($2::bigint,0) AND parent_id IS NULL`, [selId, event_id ? Number(event_id) : null])).rows[0]; return { review: again, existing: true }; }
    await log(c, r.id, actor, 'opened', { source, on_behalf_of: sel.user_id, note: r.note }, { visible: true, message: source === 'player' ? 'הפנייה התקבלה' : `הפנייה נפתחה על ידי ${source === 'agent' ? 'הסוכן' : 'הנהלה'} בשמך` });
    const st = await staffFor(c, sel.user_id);
    await notify(c, [...st.owners, ...st.admins], { kind: 'review_new', title_he: `בקשת בדיקת זמנים חדשה ${r.ref}`, body_he: `טופס ${sel.ref} · ${sel.label_he}`, link: `#/review/${r.id}`, review_id: r.id });
    await notify(c, [sel.user_id], { kind: 'review_status', title_he: `פנייה ${r.ref} התקבלה`, body_he: 'נעדכן אותך כאן בכל שלב בבדיקה.', link: `#/requests/${r.id}`, review_id: r.id });
    await signal(c, r, 'new');
    await audit(c, { actor, action: 'פתיחת בקשת בדיקת זמנים', target: { id: sel.user_id }, after: { ref: r.ref, ticket: sel.ref, source }, ip });
    return { review: r, existing: false };
  });
}

// ---------- צפייה ----------
async function assertCanView(actor, r) {
  if (actor.role === 'player') { if (Number(r.player_id) !== Number(actor.id)) throw notFound('הפנייה לא נמצאה'); return 'player'; }
  await assertInScope(actor, r.player_id);
  return actor.role === 'agent' ? 'agent' : 'staff';
}

export async function getReview(actor, id) {
  const r = (await pool.query(`SELECT r.*, p.username player_name, o.username opened_by_name, o.role opened_by_role, d.username decided_by_name, rb.username recommended_by_name,
      t.ref ticket_ref, m.home_he, m.away_he, l.name_he league_he
    FROM reviews r JOIN users p ON p.id=r.player_id JOIN users o ON o.id=r.opened_by LEFT JOIN users d ON d.id=r.decided_by LEFT JOIN users rb ON rb.id=r.recommended_by
    JOIN tickets t ON t.id=r.ticket_id JOIN ticket_selections ts ON ts.id=r.selection_id JOIN matches m ON m.id=ts.match_id JOIN leagues l ON l.id=m.league_id WHERE r.id=$1`, [Number(id)])).rows[0];
  if (!r) throw notFound('הפנייה לא נמצאה');
  const level = await assertCanView(actor, r);
  const logs = (await pool.query(`SELECT * FROM review_log WHERE review_id = ANY($1) ORDER BY at, id`, [[r.id, ...(await pool.query('SELECT id FROM reviews WHERE parent_id=$1 OR id=$2', [r.id, r.parent_id || 0])).rows.map((x) => x.id)]])).rows;
  const appeal = (await pool.query(`SELECT id, ref, status, decision, decision_reason, decided_at FROM reviews WHERE parent_id=$1`, [r.id])).rows[0] || null;
  const parent = r.parent_id ? (await pool.query(`SELECT id, ref, decision, decision_reason, decided_at, decision_level FROM reviews WHERE id=$1`, [r.parent_id])).rows[0] : null;
  const base = {
    id: r.id, ref: r.ref, ticket_id: r.ticket_id, ticket_ref: r.ticket_ref, selection_id: r.selection_id, event_id: r.event_id, status: r.status, status_he: STATUS_HE_R[r.status],
    match: `${r.home_he} – ${r.away_he}`, league: r.league_he, note: r.note, source: r.source, created_at: r.created_at, updated_at: r.updated_at,
    player_name: r.player_name, opened_by_name: r.opened_by_name, opened_by_role: r.opened_by_role,
    decision: r.decision, decision_he: r.decision ? DECISION_HE[r.decision] : null, decision_reason: r.decision_reason, decided_at: r.decided_at, money_delta: r.money_delta,
    decision_level: r.decision_level, reopened: r.reopened, reopen_reason: r.reopen_reason, parent, appeal, steps: STATUS_STEPS,
    can_appeal: level !== 'staff' && r.status === 'decided' && !r.parent_id && !appeal,
  };
  if (level !== 'staff') return { ...base, view: level, log: logs.filter((l) => l.visible_to_player).map((l) => ({ at: l.at, action: l.action, message_he: l.message_he })) };
  const analysis = await analyze(r.selection_id, r.event_id);
  const events = await relevantEvents(r.selection_id);
  return { ...base, view: 'staff', version: r.version, assigned_to: r.assigned_to, recommendation: r.recommendation, recommendation_reason: r.recommendation_reason, recommended_by_name: r.recommended_by_name,
    decided_by_name: r.decided_by_name, analysis, snapshot: r.analysis, events, log: logs, permissions: { decide: r.parent_id ? actor.role === 'owner' : canDecide(actor), check: canCheck(actor) } };
}

export async function listReviews(actor, f = {}) {
  const where = [], params = [];
  const p = (v) => { params.push(v); return `$${params.length}`; };
  if (actor.role === 'player') where.push(`r.player_id = ${p(actor.id)}`);
  else if (actor.role !== 'owner') where.push(`r.player_id IN (${SUBTREE_SQL.replace('$1', p(actor.id))})`);
  if (f.status) where.push(`r.status = ${p(f.status)}`);
  if (f.ticket) where.push(`t.ref ILIKE ${p(`%${f.ticket}%`)}`);
  if (f.ref) where.push(`r.ref ILIKE ${p(`%${f.ref}%`)}`);
  if (f.player) where.push(`pl.username ILIKE ${p(`%${f.player}%`)}`);
  if (f.agent) where.push(`ag.username ILIKE ${p(`%${f.agent}%`)}`);
  if (f.admin) where.push(`ad.username ILIKE ${p(`%${f.admin}%`)}`);
  if (f.match) where.push(`(m.home_he ILIKE ${p(`%${f.match}%`)} OR m.away_he ILIKE $${params.length} OR m.home_en ILIKE $${params.length} OR m.away_en ILIKE $${params.length})`);
  if (f.league) where.push(`(l.name_he ILIKE ${p(`%${f.league}%`)} OR l.name_en ILIKE $${params.length})`);
  if (f.from) where.push(`r.created_at >= ${p(f.from)}::date`);
  if (f.to) where.push(`r.created_at < ${p(f.to)}::date + 1`);
  if (f.match_id) where.push(`ts.match_id = ${p(Number(f.match_id))}`);
  if (f.ticket_id) where.push(`r.ticket_id = ${p(Number(f.ticket_id))}`);
  const rows = (await pool.query(
    `SELECT r.id, r.ref, r.status, r.decision, r.source, r.created_at, r.updated_at, r.money_delta, r.parent_id, r.reopened, t.ref ticket_ref, ts.label_he,
       pl.username player, ag.username agent, ad.username admin, m.home_he || ' – ' || m.away_he AS match, l.name_he league, e.text_he event_text
     FROM reviews r JOIN tickets t ON t.id=r.ticket_id JOIN ticket_selections ts ON ts.id=r.selection_id JOIN matches m ON m.id=ts.match_id JOIN leagues l ON l.id=m.league_id
     JOIN users pl ON pl.id=r.player_id LEFT JOIN users ag ON ag.id=pl.parent_id LEFT JOIN users ad ON ad.id=ag.parent_id LEFT JOIN match_events e ON e.id=r.event_id
     ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY (r.status IN ('received','appealed','escalated')) DESC, r.created_at DESC LIMIT 500`, params)).rows;
  return rows.map((x) => ({ ...x, status_he: STATUS_HE_R[x.status], decision_he: x.decision ? DECISION_HE[x.decision] : null }));
}

export async function counts(actor) {
  const l = await listReviews(actor, {});
  return { new: l.filter((x) => x.status === 'received').length, open: l.filter((x) => !['decided', 'closed'].includes(x.status)).length, appeals: l.filter((x) => x.parent_id && x.status === 'appealed').length };
}

// ---------- פעולות צוות ----------
async function lockReview(c, id, version) {
  const r = (await c.query('SELECT * FROM reviews WHERE id=$1 FOR UPDATE', [Number(id)])).rows[0];
  if (!r) throw notFound('הפנייה לא נמצאה');
  if (version != null && Number(version) !== Number(r.version)) {
    const who = r.decided_by ? (await c.query('SELECT username FROM users WHERE id=$1', [r.decided_by])).rows[0]?.username : null;
    throw conflict(`הפנייה עודכנה בינתיים${who ? ` (הוכרעה על ידי ${who})` : ''}. רענן את המסך לפני פעולה נוספת.`, 'REVIEW_CHANGED');
  }
  return r;
}

export async function staffAction(actor, id, { action, reason, recommendation, version }, ip) {
  if (actor.role === 'agent' || actor.role === 'player') throw forbidden();
  return tx(async (c) => {
    const r = await lockReview(c, id, version);
    await assertInScope(actor, r.player_id, c);
    if (!canCheck(actor)) throw forbidden('אין לך הרשאת בדיקת זמנים');
    if (['decided', 'closed'].includes(r.status) && action !== 'note') throw conflict('הפנייה כבר הוכרעה', 'REVIEW_DECIDED');
    let status = r.status, msg = null;
    if (action === 'take') { status = 'in_review'; msg = 'הפנייה בבדיקה'; await c.query('UPDATE reviews SET assigned_to=$2 WHERE id=$1', [r.id, actor.id]); }
    else if (action === 'request_data') { if (!reason) throw bad('יש לפרט איזה אימות נדרש'); status = 'awaiting_data'; msg = 'הפנייה ממתינה לאימות נתונים מספק הנתונים'; }
    else if (action === 'escalate' || action === 'recommend') {
      if (action === 'recommend') {
        if (!['keep', 'void'].includes(recommendation)) throw bad('המלצה לא תקינה');
        if (!reason) throw bad('יש לנמק את ההמלצה');
        await c.query('UPDATE reviews SET recommendation=$2, recommendation_reason=$3, recommended_by=$4 WHERE id=$1', [r.id, recommendation, reason, actor.id]);
      }
      status = 'escalated'; msg = 'הפנייה הועברה להכרעת האדמין הראשי';
      const st = await staffFor(c, r.player_id);
      await notify(c, st.owners, { kind: 'review_escalated', title_he: `פנייה ${r.ref} הועברה אליך`, body_he: action === 'recommend' ? `המלצת ${actor.username}: ${recommendation === 'void' ? 'לפסול' : 'להשאיר בתוקף'} — ${reason}` : String(reason || ''), link: `#/review/${r.id}`, review_id: r.id });
    } else if (action === 'note') { if (!reason) throw bad('הערה ריקה'); }
    else throw bad('פעולה לא מוכרת');
    const u = (await c.query(`UPDATE reviews SET status=$2, version=version+1, updated_at=now() WHERE id=$1 RETURNING *`, [r.id, status])).rows[0];
    await log(c, r.id, actor, action, { reason, recommendation }, { visible: !!msg, message: msg });
    if (msg) await notify(c, [r.player_id], { kind: 'review_status', title_he: `פנייה ${r.ref}: ${STATUS_HE_R[status]}`, body_he: msg, link: `#/requests/${r.id}`, review_id: r.id });
    await signal(c, u, action);
    return u;
  });
}

// תצוגה מקדימה: מה ישתנה בטופס וביתרה אם תתקבל ההחלטה
export async function previewDecision(actor, id, decision) {
  const r = (await pool.query('SELECT * FROM reviews WHERE id=$1', [Number(id)])).rows[0];
  if (!r) throw notFound();
  await assertInScope(actor, r.player_id);
  const t = (await pool.query('SELECT * FROM tickets WHERE id=$1', [r.ticket_id])).rows[0];
  const sels = (await pool.query('SELECT ts.*, o.result o_result FROM ticket_selections ts JOIN outcomes o ON o.id=ts.outcome_id WHERE ts.ticket_id=$1 ORDER BY ts.id', [r.ticket_id])).rows;
  const bal = (await pool.query('SELECT balance FROM users WHERE id=$1', [r.player_id])).rows[0].balance;
  const before = computeTicket(t, sels);
  const after = computeTicket(t, sels.map((s) => (s.id === Number(r.selection_id) ? (decision === 'void' ? { ...s, result: 'void' } : s.void_override ? { ...s, result: s.o_result } : s) : s)));
  const delta = after.status === before.status && after.payout === t.payout ? 0 : (after.payout - t.payout);
  return {
    decision, ticket_ref: t.ref, kind: t.kind,
    before: { status: t.status, status_he: STATUS_HE[t.status], payout: t.payout, total_odds: Number(t.eff_total_odds ?? t.total_odds), potential_return: t.eff_potential_return ?? t.potential_return },
    after: { status: after.status, status_he: STATUS_HE[after.status], payout: after.payout, total_odds: after.total_odds, potential_return: after.potential_return },
    balance_before: bal, balance_after: bal + delta, delta,
    selections: sels.map((s) => ({ id: s.id, label: s.label_he, odds: s.odds, result: s.id === Number(r.selection_id) && decision === 'void' ? 'void' : s.result, affected: s.id === Number(r.selection_id) })),
  };
}

export async function decide(actor, id, { decision, reason, version, message_he }, ip) {
  if (!['keep', 'void', 'no_data'].includes(decision)) throw bad('החלטה לא תקינה');
  if (!reason || String(reason).trim().length < 5) throw bad('נדרש נימוק להחלטה (לפחות 5 תווים)');
  return tx(async (c) => {
    await assertWriteAuthority(c);
    const r = await lockReview(c, id, version);
    await assertInScope(actor, r.player_id, c);
    if (r.parent_id ? actor.role !== 'owner' : !canDecide(actor)) throw forbidden(r.parent_id ? 'הכרעה בערעור שמורה לאדמין הראשי' : 'אין לך הרשאת הכרעה — אפשר להעביר המלצה לאדמין הראשי');
    if (['decided', 'closed'].includes(r.status)) throw conflict('הפנייה כבר הוכרעה — אין החלטה כפולה', 'REVIEW_DECIDED');
    const analysis = await analyze(r.selection_id, r.event_id, c);
    // כלל 25 השניות חוסם פסילה לכל דרגות הניהול כשהתנאי לא מתקיים
    if (decision === 'void' && !analysis.can_void) throw new AppError(409, 'VOID_BLOCKED', `פסילה מכוח כלל הזמן חסומה: ${analysis.verdict_he}`, { verdict: analysis.verdict });
    let money = { delta: 0 };
    const sel = (await c.query('SELECT ts.*, o.result o_result FROM ticket_selections ts JOIN outcomes o ON o.id=ts.outcome_id WHERE ts.id=$1 FOR UPDATE OF ts', [r.selection_id])).rows[0];
    const targetId = r.parent_id ? r.parent_id : r.id;
    if (decision === 'void' && !sel.void_override) {
      await c.query(`UPDATE ticket_selections SET void_override=true, void_review_id=$2, result='void' WHERE id=$1`, [sel.id, r.id]);
      money = await reconcileWith(c, r.ticket_id, { reviewId: r.id, note: `פסילת בחירה בעקבות בדיקת זמנים ${r.ref}` });
    } else if (decision !== 'void' && sel.void_override) {
      // ערעור שהפך פסילה קודמת: הבחירה חוזרת לתוצאה הרשמית מהספק
      await c.query(`UPDATE ticket_selections SET void_override=false, void_review_id=NULL, result=$2 WHERE id=$1`, [sel.id, sel.o_result]);
      money = await reconcileWith(c, r.ticket_id, { reviewId: r.id, note: `ביטול פסילה בעקבות ערעור ${r.ref}` });
    }
    const level = actor.role === 'owner' ? 'owner' : 'admin';
    const u = (await c.query(
      `UPDATE reviews SET status='decided', decision=$2, decision_reason=$3, decided_by=$4, decided_at=now(), decision_level=$5, analysis=$6, money_delta=money_delta+$7, version=version+1, updated_at=now() WHERE id=$1 RETURNING *`,
      [r.id, decision, String(reason).trim(), actor.id, level, analysis, money.delta || 0])).rows[0];
    if (r.parent_id) await c.query(`UPDATE reviews SET status='closed', updated_at=now(), version=version+1 WHERE id=$1`, [r.parent_id]);
    const moneyTxt = money.delta ? ` השפעה כספית: ${money.delta > 0 ? 'זיכוי' : 'חיוב'} של ${(Math.abs(money.delta) / 100).toFixed(2)} ₪.` : ' אין שינוי ביתרה.';
    const playerMsg = `${DECISION_HE[decision]}. ${message_he || reason}.${moneyTxt}`;
    await log(c, r.id, actor, 'decided', { decision, reason, verdict: analysis.verdict, delta_ms: analysis.delta_ms, source: analysis.event?.source, money_delta: money.delta || 0, target: targetId }, { visible: true, message: playerMsg });
    await notify(c, [r.player_id], { kind: 'review_decided', title_he: `החלטה בפנייה ${r.ref}`, body_he: playerMsg, link: `#/requests/${r.id}`, review_id: r.id });
    await signal(c, u, 'decided');
    await audit(c, { actor, action: `הכרעה בבדיקת זמנים: ${DECISION_HE[decision]}`, target: { id: r.player_id }, before: { status: r.status }, after: { ref: r.ref, decision, reason, money_delta: money.delta || 0, verdict: analysis.verdict }, ip });
    return { review: u, money };
  });
}

// ---------- ערעור ----------
export async function appeal(actor, id, { note }, ip) {
  return tx(async (c) => {
    const r = await lockReview(c, id);
    if (actor.role === 'player') { if (Number(r.player_id) !== Number(actor.id)) throw notFound(); }
    else if (actor.role === 'agent') await assertInScope(actor, r.player_id, c);
    else throw forbidden('ערעור מוגש על ידי השחקן או הסוכן שלו');
    if (r.status !== 'decided' || r.parent_id) throw conflict('אפשר לערער רק על החלטה סופית, פעם אחת');
    if (!note || String(note).trim().length < 3) throw bad('נא לפרט את נימוק הערעור');
    const st = await staffFor(c, r.player_id);
    const a = (await c.query(
      `INSERT INTO reviews(ref, ticket_id, selection_id, event_id, player_id, opened_by, source, note, status, parent_id, assigned_to)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'appealed',$9,$10) RETURNING *`,
      [`${r.ref}-ע`, r.ticket_id, r.selection_id, r.event_id, r.player_id, actor.id, actor.role === 'agent' ? 'agent' : 'player', String(note).slice(0, 1000), r.id, st.owners[0] || null])).rows[0];
    await c.query(`UPDATE reviews SET status='appealed', version=version+1, updated_at=now() WHERE id=$1`, [r.id]);
    await log(c, r.id, actor, 'appealed', { note, appeal_id: a.id }, { visible: true, message: 'הוגש ערעור — הועבר לאדמין הראשי עם כל החומר' });
    await log(c, a.id, actor, 'appeal_opened', { parent: r.ref, previous_decision: r.decision, previous_reason: r.decision_reason, decided_by: r.decided_by, level: r.decision_level }, { visible: true, message: 'הערעור התקבל' });
    await notify(c, st.owners, { kind: 'review_appeal', title_he: `ערעור על פנייה ${r.ref}`, body_he: `החלטה קודמת: ${DECISION_HE[r.decision]} — ${r.decision_reason}. נימוק הערעור: ${note}`, link: `#/review/${a.id}`, review_id: a.id });
    await notify(c, [r.player_id], { kind: 'review_status', title_he: `ערעור על פנייה ${r.ref} התקבל`, body_he: 'הערעור הועבר לאדמין הראשי.', link: `#/requests/${r.id}`, review_id: r.id });
    await signal(c, a, 'appeal');
    await audit(c, { actor, action: 'ערעור על החלטת בדיקת זמנים', target: { id: r.player_id }, after: { ref: a.ref, parent: r.ref }, ip });
    return { review: a };
  });
}

// ---------- פתיחה מחדש אחרי תיקון ספק (VAR / תיקון זמן / סתירה) ----------
export async function reopenForEvents(touched) {
  for (const t of touched || []) {
    await tx(async (c) => {
      const rs = (await c.query(`SELECT * FROM reviews WHERE event_id=$1 FOR UPDATE`, [t.id])).rows;
      for (const r of rs) {
        const wasDecided = ['decided', 'closed'].includes(r.status);
        const u = (await c.query(`UPDATE reviews SET status = CASE WHEN status IN ('decided','closed','awaiting_data') THEN 'in_review' ELSE status END,
          reopened = reopened + 1, reopen_reason=$2, version=version+1, updated_at=now() WHERE id=$1 RETURNING *`, [r.id, t.reason])).rows[0];
        // ההחלטה הקודמת נשמרת ביומן; הבדיקה חוזרת לתור
        await log(c, r.id, null, 'reopened', { reason: t.reason, previous_decision: r.decision, previous_reason: r.decision_reason, decided_at: r.decided_at }, { visible: true, message: `הפנייה נפתחה מחדש: ${t.reason}` });
        if (wasDecided) await c.query(`UPDATE reviews SET decision=NULL WHERE id=$1`, [r.id]);
        await notify(c, [r.player_id], { kind: 'review_status', title_he: `פנייה ${r.ref} נפתחה מחדש`, body_he: t.reason, link: `#/requests/${r.id}`, review_id: r.id });
        const st = await staffFor(c, r.player_id);
        await notify(c, [...st.owners, ...st.admins], { kind: 'review_reopened', title_he: `פנייה ${r.ref} נפתחה מחדש`, body_he: t.reason, link: `#/review/${r.id}`, review_id: r.id });
        await signal(c, u, 'reopened');
      }
    });
  }
}

// ---------- דוח בקשות ----------
export async function reviewReport(actor, f = {}) {
  const list = await listReviews(actor, f);
  const ids = list.map((x) => x.id);
  const extra = ids.length ? (await pool.query(
    `SELECT r.id, e.source provider, (SELECT coalesce(sum(amount),0) FROM transactions tx WHERE tx.review_id=r.id)::bigint money,
       (SELECT count(*) FROM transactions tx WHERE tx.review_id=r.id AND tx.amount > 0)::int credits
     FROM reviews r LEFT JOIN match_events e ON e.id=r.event_id WHERE r.id = ANY($1)`, [ids])).rows : [];
  const ex = new Map(extra.map((x) => [x.id, x]));
  const group = f.group || 'league';
  const key = (x) => ({ agent: x.agent, admin: x.admin, league: x.league, provider: ex.get(x.id)?.provider || '—', day: new Date(x.created_at).toISOString().slice(0, 10) }[group] || '—');
  const g = new Map();
  for (const x of list) {
    const k = key(x) || '—';
    const a = g.get(k) || { key: k, total: 0, kept: 0, voided: 0, no_data: 0, open: 0, appeals: 0, credits: 0, money: 0, ids: [] };
    a.total++; a.ids.push(x.id);
    if (x.parent_id) a.appeals++;
    if (x.decision === 'keep') a.kept++; else if (x.decision === 'void') a.voided++; else if (x.decision === 'no_data') a.no_data++; else a.open++;
    a.credits += ex.get(x.id)?.credits || 0; a.money += Number(ex.get(x.id)?.money || 0);
    g.set(k, a);
  }
  const rows = [...g.values()].sort((a, b) => b.total - a.total);
  const total = rows.reduce((t, r) => { for (const k of ['total', 'kept', 'voided', 'no_data', 'open', 'appeals', 'credits', 'money']) t[k] = (t[k] || 0) + r[k]; return t; }, {});
  return { group, rows, total, list };
}
