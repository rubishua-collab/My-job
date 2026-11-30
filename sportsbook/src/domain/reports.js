// דוחות לפי תאריך, אדמין, סוכן ושחקן — כל סכום ניתן לפירוט עד הטפסים והתנועות שמהם חושב
import { pool } from '../db/pool.js';
import { assertInScope, subtreeIds, can } from './users.js';
import { forbidden, bad } from '../lib/errors.js';
import { STATUS_HE } from './tickets.js';

const GROUP_COL = { admin: 'admin_id', agent: 'agent_id', player: 'player_id', day: 'day' };
const TX_HE = { stake: 'חיוב הימור', payout: 'החזר זכייה', refund: 'החזר ביטול', correction: 'תיקון הכרעה', deposit: 'הפקדה', withdrawal: 'משיכה', adjustment: 'התאמה' };

function range({ from, to }) {
  const f = from && /^\d{4}-\d{2}-\d{2}$/.test(from) ? from : new Date(Date.now() - 6 * 864e5).toISOString().slice(0, 10);
  const t = to && /^\d{4}-\d{2}-\d{2}$/.test(to) ? to : new Date().toISOString().slice(0, 10);
  if (f > t) throw bad('טווח תאריכים לא תקין');
  return { from: f, to: t };
}

async function playerSet(actor, underId) {
  if (underId) await assertInScope(actor, underId);
  const root = underId ? Number(underId) : actor.role === 'owner' ? null : actor.id;
  const scope = root ? (await pool.query(`WITH RECURSIVE tree AS (SELECT id FROM users WHERE id=$1 UNION ALL SELECT u.id FROM users u JOIN tree t ON u.parent_id=t.id) SELECT id FROM tree`, [root])).rows.map((r) => Number(r.id)) : null;
  return scope;
}

const P_CTE = `p AS (SELECT pl.id player_id, pl.username player_name, ag.id agent_id, ag.username agent_name, ad.id admin_id, ad.username admin_name
  FROM users pl LEFT JOIN users ag ON ag.id=pl.parent_id LEFT JOIN users ad ON ad.id=ag.parent_id
  WHERE pl.role='player' AND ($1::bigint[] IS NULL OR pl.id = ANY($1)))`;

export async function summary(actor, params) {
  if (actor.role === 'player') throw forbidden();
  const { from, to } = range(params);
  const group = GROUP_COL[params.group] ? params.group : actor.role === 'owner' ? 'admin' : actor.role === 'admin' ? 'agent' : 'player';
  const scope = await playerSet(actor, params.under);
  const gcol = group === 'day' ? `to_char(tx.at AT TIME ZONE 'Asia/Jerusalem','YYYY-MM-DD')` : `p.${GROUP_COL[group]}`;
  const gname = group === 'day' ? gcol : `p.${group}_name`;
  const rows = (await pool.query(
    `WITH ${P_CTE}
     SELECT ${gcol} AS key, ${group === 'day' ? gcol : `max(${gname})`} AS name,
       coalesce(-sum(tx.amount) FILTER (WHERE tx.type='stake'),0)::bigint stakes,
       count(tx.id) FILTER (WHERE tx.type='stake')::int tickets,
       coalesce(sum(tx.amount) FILTER (WHERE tx.type='payout'),0)::bigint payouts,
       coalesce(sum(tx.amount) FILTER (WHERE tx.type='refund'),0)::bigint refunds,
       coalesce(sum(tx.amount) FILTER (WHERE tx.type='correction'),0)::bigint corrections,
       coalesce(sum(tx.amount) FILTER (WHERE tx.type IN ('deposit','withdrawal')),0)::bigint deposits
     FROM p JOIN transactions tx ON tx.user_id=p.player_id
       AND tx.at >= ($2::date AT TIME ZONE 'Asia/Jerusalem') AND tx.at < (($3::date + 1) AT TIME ZONE 'Asia/Jerusalem')
     GROUP BY 1 ORDER BY 2`, [scope, from, to])).rows;
  const open = (await pool.query(
    `WITH ${P_CTE} SELECT ${group === 'day' ? `to_char(t.created_at AT TIME ZONE 'Asia/Jerusalem','YYYY-MM-DD')` : `p.${GROUP_COL[group]}`} AS key,
       count(*)::int open_count, coalesce(sum(t.stake),0)::bigint open_stake, coalesce(sum(t.potential_return),0)::bigint open_liability
     FROM p JOIN tickets t ON t.user_id=p.player_id AND t.status='open'
       AND t.created_at >= ($2::date AT TIME ZONE 'Asia/Jerusalem') AND t.created_at < (($3::date + 1) AT TIME ZONE 'Asia/Jerusalem')
     GROUP BY 1`, [scope, from, to])).rows;
  const out = rows.map((r) => ({ ...r, ...(open.find((o) => String(o.key) === String(r.key)) || { open_count: 0, open_stake: 0, open_liability: 0 }) }));
  for (const o of open) if (!out.find((r) => String(r.key) === String(o.key))) out.push({ key: o.key, name: o.key, stakes: 0, tickets: 0, payouts: 0, refunds: 0, corrections: 0, deposits: 0, ...o });
  for (const r of out) r.gross = r.stakes - r.payouts - r.refunds - r.corrections; // רווח גולמי למפעיל
  const total = out.reduce((a, r) => { for (const k of ['stakes', 'tickets', 'payouts', 'refunds', 'corrections', 'deposits', 'open_count', 'open_stake', 'open_liability', 'gross']) a[k] = (a[k] || 0) + Number(r[k] || 0); return a; }, {});
  if (group !== 'day' && group !== 'player') {
    // שמות לקבוצות שאין להן תנועות עדיין לא מוצגים — רק פעילות בפועל
  }
  return { from, to, group, under: params.under || null, rows: out, total };
}

// פירוט: מאיזה טפסים ותנועות חושב הסכום
export async function detail(actor, params) {
  if (actor.role === 'player') throw forbidden();
  const { from, to } = range(params);
  const scope = await playerSet(actor, params.under);
  const metric = params.metric;
  if (metric === 'open') {
    const rows = (await pool.query(
      `WITH ${P_CTE} SELECT t.id, t.ref, t.created_at, t.stake, t.total_odds, t.potential_return, t.status, t.kind, p.player_name, p.agent_name, p.admin_name
       FROM p JOIN tickets t ON t.user_id=p.player_id AND t.status='open'
       AND t.created_at >= ($2::date AT TIME ZONE 'Asia/Jerusalem') AND t.created_at < (($3::date + 1) AT TIME ZONE 'Asia/Jerusalem')
       ORDER BY t.created_at DESC LIMIT 2000`, [scope, from, to])).rows;
    return { kind: 'tickets', rows: rows.map((r) => ({ ...r, status_he: STATUS_HE[r.status] })) };
  }
  const types = { stakes: ['stake'], tickets: ['stake'], payouts: ['payout'], refunds: ['refund'], corrections: ['correction'], deposits: ['deposit', 'withdrawal'], gross: ['stake', 'payout', 'refund', 'correction'] }[metric];
  if (!types) throw bad('מדד לא תקין');
  const rows = (await pool.query(
    `WITH ${P_CTE} SELECT tx.id, tx.at, tx.type, tx.amount, tx.balance_after, tx.note, t.ref ticket_ref, t.id ticket_id, t.status ticket_status, p.player_name, p.agent_name, p.admin_name
     FROM p JOIN transactions tx ON tx.user_id=p.player_id LEFT JOIN tickets t ON t.id=tx.ticket_id
     WHERE tx.type = ANY($4) AND tx.at >= ($2::date AT TIME ZONE 'Asia/Jerusalem') AND tx.at < (($3::date + 1) AT TIME ZONE 'Asia/Jerusalem')
     ${params.day ? `AND to_char(tx.at AT TIME ZONE 'Asia/Jerusalem','YYYY-MM-DD') = $5` : ''}
     ORDER BY tx.at DESC LIMIT 5000`, params.day ? [scope, from, to, types, params.day] : [scope, from, to, types])).rows;
  return { kind: 'transactions', rows: rows.map((r) => ({ ...r, type_he: TX_HE[r.type], ticket_status_he: r.ticket_status ? STATUS_HE[r.ticket_status] : null })) };
}

export function toCsv(rep) {
  const head = ['שם', 'טפסים', 'סכומי הימור', 'החזרי זכייה', 'החזרי ביטול', 'תיקונים', 'רווח גולמי', 'טפסים פתוחים', 'סכום פתוח', 'הפקדות'];
  const money = (v) => (Number(v || 0) / 100).toFixed(2);
  const esc = (s) => `"${String(s ?? '').replace(/"/g, '""')}"`;
  const lines = [head.map(esc).join(',')];
  for (const r of [...rep.rows, { ...rep.total, name: 'סה״כ' }]) {
    lines.push([r.name, r.tickets, money(r.stakes), money(r.payouts), money(r.refunds), money(r.corrections), money(r.gross), r.open_count, money(r.open_stake), money(r.deposits)].map(esc).join(','));
  }
  return '﻿' + lines.join('\r\n');
}

export function assertExport(actor) {
  if (!can(actor, 'export_reports')) throw forbidden('אין לך הרשאה לייצא דוחות');
}

export { TX_HE, subtreeIds };
