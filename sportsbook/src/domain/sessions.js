// התחברות, הפעלות ואימות דו־שלבי
import { pool } from '../db/pool.js';
import { config } from '../lib/config.js';
import { randomToken, sha256, verifyPassword, newTotpSecret, verifyTotp } from '../lib/crypto.js';
import { AppError, unauthorized } from '../lib/errors.js';
import { audit } from './audit.js';

const SURFACE_ROLES = { player: ['player'], admin: ['owner', 'admin', 'agent'] };
const attempts = new Map();

export async function login(surface, username, password, { ip, ua }) {
  const key = `${ip}|${String(username).toLowerCase()}`;
  const a = attempts.get(key) || { n: 0, t: 0 };
  if (a.n >= 6 && Date.now() - a.t < 10 * 60e3) throw new AppError(429, 'RATE_LIMIT', 'יותר מדי ניסיונות. נסה שוב בעוד כמה דקות.');
  const u = (await pool.query('SELECT * FROM users WHERE lower(username)=lower($1)', [String(username || '').trim()])).rows[0];
  const ok = u && verifyPassword(password, u.pass_hash) && SURFACE_ROLES[surface].includes(u.role);
  if (!ok) {
    attempts.set(key, { n: a.n + 1, t: Date.now() });
    if (u) await audit(null, { actor: u, action: 'כניסה נכשלה', target: u, ip });
    throw new AppError(401, 'BAD_LOGIN', 'שם משתמש או סיסמה שגויים');
  }
  attempts.delete(key);
  if (u.status !== 'active' && surface === 'admin') throw new AppError(403, 'SUSPENDED', 'החשבון מושעה');
  const token = randomToken();
  const hours = surface === 'admin' ? config.adminSessionHours : config.sessionHours;
  await pool.query(
    `INSERT INTO sessions(token_hash, user_id, surface, mfa_ok, expires_at, user_agent, ip) VALUES ($1,$2,$3,$4, now() + ($5 || ' hours')::interval, $6, $7)`,
    [sha256(token), u.id, surface, surface === 'player', String(hours), String(ua || '').slice(0, 200), ip]);
  await audit(null, { actor: u, action: surface === 'admin' ? 'כניסה לפאנל (שלב סיסמה)' : 'כניסה', target: u, ip });
  return { token, user: u, maxAge: hours * 3600 };
}

export async function sessionFromToken(surface, token) {
  if (!token) return null;
  const r = (await pool.query(
    `UPDATE sessions SET last_seen=now() WHERE token_hash=$1 AND surface=$2 AND expires_at > now() RETURNING *`, [sha256(token), surface])).rows[0];
  if (!r) return null;
  const u = (await pool.query('SELECT * FROM users WHERE id=$1', [r.user_id])).rows[0];
  if (!u) return null;
  // מנהל מושעה — מנותק מיד
  if (surface === 'admin' && u.status !== 'active') return null;
  // כניסה לחשבון מתוך הניהול: בכל בקשה נבדק מחדש שהגישה הזמנית עדיין מותרת
  const IM = await import('./impersonation.js');
  if (surface === 'admin' && r.act_user_id) return IM.resolveAdmin({ session: r, user: u });
  if (surface === 'player' && r.impersonator_id) return IM.resolvePlayer({ session: r, user: u });
  return { session: r, user: u };
}

export async function logout(token) {
  if (!token) return;
  const h = sha256(token);
  const r = (await pool.query('DELETE FROM sessions WHERE token_hash=$1 RETURNING surface, imp_id, impersonator_id', [h])).rows[0];
  const IM = await import('./impersonation.js');
  if (r?.surface === 'admin') await IM.onAdminLogout(h);
  if (r?.impersonator_id) await pool.query(`UPDATE impersonations SET ended_at=now(), end_reason='יציאה' WHERE id=$1 AND ended_at IS NULL`, [r.imp_id]);
}

// שלב שני למנהלים — חובה. בכניסה הראשונה: יצירת מפתח והצגת QR לאפליקציית אימות.
export async function totpStatus(user) {
  if (user.totp_enabled) return { need: 'code' };
  let secret = user.totp_secret;
  if (!secret) { secret = newTotpSecret(); await pool.query('UPDATE users SET totp_secret=$2 WHERE id=$1', [user.id, secret]); }
  const issuer = encodeURIComponent('ORBET ניהול');
  const otpauth = `otpauth://totp/${issuer}:${encodeURIComponent(user.username)}?secret=${secret}&issuer=${issuer}&digits=6&period=30`;
  const QR = (await import('qrcode')).default;
  const qr = await QR.toDataURL(otpauth, { margin: 1, width: 220 });
  return { need: 'setup', secret, otpauth, qr };
}

export async function verifySecondFactor(token, user, code, ip) {
  const u = (await pool.query('SELECT * FROM users WHERE id=$1', [user.id])).rows[0];
  if (!u.totp_secret || !verifyTotp(u.totp_secret, code)) {
    await audit(null, { actor: u, action: 'קוד אימות שגוי', target: u, ip });
    throw new AppError(401, 'BAD_TOTP', 'קוד האימות שגוי או שפג תוקפו');
  }
  if (!u.totp_enabled) await pool.query('UPDATE users SET totp_enabled=true WHERE id=$1', [u.id]);
  await pool.query('UPDATE sessions SET mfa_ok=true WHERE token_hash=$1', [sha256(token)]);
  await audit(null, { actor: u, action: u.totp_enabled ? 'כניסה לפאנל (אימות דו־שלבי)' : 'הפעלת אימות דו־שלבי', target: u, ip });
  return { ok: true };
}

export function requireUser(ctx) { if (!ctx.user) throw unauthorized(); return ctx.user; }
