// לפני הפעלה מסחרית: מה הוגדר, מה אומת ומה חסר
import { pool, tx } from '../db/pool.js';
import { config } from '../lib/config.js';
import { audit } from './audit.js';
import { bad, forbidden } from '../lib/errors.js';

export const COMPLIANCE_ITEMS = [
  ['jurisdiction_country', 'מדינת הפעילות'],
  ['jurisdiction_region', 'אזור / מחוז הפעילות'],
  ['regulator', 'הרגולטור המפקח'],
  ['license_number', 'מספר רישיון'],
  ['license_expiry', 'תוקף הרישיון'],
  ['service_areas', 'אזורי שירות מורשים (קודי מדינה)'],
  ['min_age', 'גיל מינימלי לפי החוק המקומי'],
  ['kyc_provider', 'ספק אימות זהות וגיל'],
  ['geo_provider', 'ספק אימות מיקום'],
  ['payment_provider', 'ספק תשלומים'],
  ['rg_rules', 'כללי משחק אחראי ומועדי כניסה לתוקף לפי השוק'],
  ['feed_rights', 'זכויות שימוש מסחריות בנתוני הספורט וביחסים'],
  ['local_domain', 'דומיין מקומי לכל שוק (קפריסין: ‎.com.cy · יוון: ‎.gr)'],
  ['regulator_server', 'שרת בקרה/רישום ברשות המדינה (יוון: ״safe server״ בתחומי יוון המחובר ל-HGC)'],
  ['certified_systems', 'הסמכת המערכת ומחולל ההימורים במעבדה מאושרת לכל רגולטור'],
  ['agents_permitted', 'אישור משפטי למודל סוכני השטח בכל שוק'],
  ['support_contact', 'פרטי תמיכה ופנייה לרגולטור'],
  ['privacy_officer', 'אחראי הגנת פרטיות'],
];

export async function ensureComplianceItems(c = pool) {
  let i = 0;
  for (const [key, label] of COMPLIANCE_ITEMS) {
    await c.query(`INSERT INTO compliance_items(key, label_he, sort) VALUES ($1,$2,$3) ON CONFLICT (key) DO UPDATE SET label_he=$2, sort=$3`, [key, label, i++]);
  }
}

export async function complianceStatus(c = pool) {
  const items = (await c.query('SELECT * FROM compliance_items ORDER BY sort')).rows;
  const missing = items.filter((x) => x.status === 'missing');
  const unverified = items.filter((x) => x.status === 'configured');
  return { mode: config.mode, items, missing: missing.length, unverified: unverified.length, ready: items.length > 0 && missing.length === 0 && unverified.length === 0 };
}

export async function updateComplianceItem(actor, key, { value, status, evidence }, ip) {
  if (actor.role !== 'owner') throw forbidden('רק האדמין הראשי מגדיר את פרטי הרישוי והציות');
  return tx(async (c) => {
    const cur = (await c.query('SELECT * FROM compliance_items WHERE key=$1 FOR UPDATE', [key])).rows[0];
    if (!cur) throw bad('פריט לא קיים');
    const v = value === undefined ? cur.value : String(value).trim() || null;
    let st = status || (v ? (cur.status === 'verified' && v === cur.value ? 'verified' : 'configured') : 'missing');
    if (st === 'verified' && !v) throw bad('אי אפשר לסמן כמאומת פריט ריק');
    if (st === 'verified' && !String(evidence || cur.evidence || '').trim()) throw bad('לסימון ״אומת״ יש לצרף אסמכתה (מספר מסמך, תאריך אישור או קישור)');
    await c.query(`UPDATE compliance_items SET value=$2, status=$3, evidence=coalesce($4, evidence),
      verified_by = CASE WHEN $3='verified' THEN $5::bigint ELSE NULL END, verified_at = CASE WHEN $3='verified' THEN now() ELSE NULL END WHERE key=$1`,
      [key, v, st, evidence ?? null, actor.id]);
    await audit(c, { actor, action: `ציות: ${cur.label_he}`, before: { value: cur.value, status: cur.status }, after: { value: v, status: st }, ip });
    return { key, value: v, status: st };
  });
}
