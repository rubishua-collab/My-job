// כלים משותפים: כסף באגורות, תאריכים לפי שעון ישראל, מזהים והצפנה.
import crypto from 'node:crypto';

export const TZ = 'Asia/Jerusalem';

export class HttpError extends Error {
  constructor(status, message, extra) { super(message); this.status = status; this.extra = extra || {}; }
}
export const err = (status, message, extra) => new HttpError(status, message, extra);

// ---------- כסף ----------
// כל הסכומים נשמרים כמספרים שלמים באגורות.
export function toAg(v) {
  if (v === null || v === undefined || v === '') return 0;
  const n = typeof v === 'number' ? v : Number(String(v).replace(/[₪,\s]/g, ''));
  if (!Number.isFinite(n)) throw err(400, 'סכום לא תקין');
  return Math.round(n * 100);
}
export const ils = (ag) => {
  const n = (ag || 0) / 100;
  return new Intl.NumberFormat('he-IL', { minimumFractionDigits: Number.isInteger(n) ? 0 : 2, maximumFractionDigits: 2 }).format(n) + ' ₪';
};

// ---------- תאריכים (ישראל) ----------
const dateFmt = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' });
export const todayIL = (t = Date.now()) => dateFmt.format(new Date(t));
export const isDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s || '')) && !Number.isNaN(Date.parse(s + 'T00:00:00Z'));
export function needDate(s, label = 'תאריך') { if (!isDate(s)) throw err(400, `${label} לא תקין`); return s; }
export function addDays(d, n) { const x = new Date(d + 'T12:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); }
export function addMonths(d, n) {
  const [y, m, day] = d.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1 + n, 1, 12));
  const last = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 0, 12)).getUTCDate();
  t.setUTCDate(Math.min(day, last));
  return t.toISOString().slice(0, 10);
}
export const daysBetween = (a, b) => Math.round((Date.parse(b + 'T12:00:00Z') - Date.parse(a + 'T12:00:00Z')) / 864e5);
export const dow = (d) => new Date(d + 'T12:00:00Z').getUTCDay(); // 0=ראשון
export const dmy = (d) => (d ? d.split('-').reverse().join('.') : '');
export const hhmm = (t) => new Date(t).toLocaleTimeString('he-IL', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hour12: false });
export const dtIL = (t) => `${dmy(todayIL(t))} ${hhmm(t)}`;

// תקופת חשבון שמכילה תאריך: שבועית (לפי יום תחילת שבוע) או חודשית
export function periodOf(date, type, weekStart = 0) {
  if (type === 'month') {
    const s = date.slice(0, 8) + '01';
    return { start: s, end: addDays(addMonths(s, 1), -1), type };
  }
  const back = (dow(date) - weekStart + 7) % 7;
  const s = addDays(date, -back);
  return { start: s, end: addDays(s, 6), type: 'week' };
}

// ---------- מזהים והצפנה ----------
export const rid = (n = 32) => crypto.randomBytes(n).toString('base64url');
export const sha256 = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');
export const b64u = (b) => Buffer.from(b).toString('base64url');
export const unb64u = (s) => Buffer.from(String(s || ''), 'base64url');

export function hashPassword(pw) {
  const salt = crypto.randomBytes(16);
  const h = crypto.scryptSync(String(pw), salt, 64, { N: 16384, r: 8, p: 1 });
  return `scrypt$${salt.toString('base64')}$${h.toString('base64')}`;
}
export function checkPassword(pw, stored) {
  try {
    const [, s, h] = String(stored).split('$');
    const a = crypto.scryptSync(String(pw), Buffer.from(s, 'base64'), 64, { N: 16384, r: 8, p: 1 });
    const b = Buffer.from(h, 'base64');
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  } catch { return false; }
}
export function strongPassword(pw) {
  pw = String(pw || '');
  if (pw.length < 10) throw err(400, 'הסיסמה צריכה להכיל לפחות 10 תווים');
  if (!/\d/.test(pw) || !/[^\d]/.test(pw)) throw err(400, 'הסיסמה צריכה לשלב אותיות ומספרים');
}

// הצפנה סימטרית (AES-256-GCM) לקבצים ולסודות שנשמרים בדיסק
export function seal(key, buf) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', key, iv);
  const ct = Buffer.concat([c.update(buf), c.final()]);
  return Buffer.concat([Buffer.from('SH1'), iv, c.getAuthTag(), ct]);
}
export function unseal(key, buf) {
  if (buf.subarray(0, 3).toString() !== 'SH1') throw new Error('bad file');
  const iv = buf.subarray(3, 15), tag = buf.subarray(15, 31), ct = buf.subarray(31);
  const d = crypto.createDecipheriv('aes-256-gcm', key, iv); d.setAuthTag(tag);
  return Buffer.concat([d.update(ct), d.final()]);
}

// ---------- TOTP (RFC 6238) ----------
const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
export const b32enc = (buf) => { let bits = 0, v = 0, out = ''; for (const x of buf) { v = (v << 8) | x; bits += 8; while (bits >= 5) { out += B32[(v >>> (bits - 5)) & 31]; bits -= 5; } } if (bits) out += B32[(v << (5 - bits)) & 31]; return out; };
const b32dec = (s) => { let bits = 0, v = 0; const out = []; for (const ch of String(s).replace(/[\s=]/g, '').toUpperCase()) { const i = B32.indexOf(ch); if (i < 0) continue; v = (v << 5) | i; bits += 5; if (bits >= 8) { out.push((v >>> (bits - 8)) & 255); bits -= 8; } } return Buffer.from(out); };
export function hotp(secret, counter) {
  const c = Buffer.alloc(8); c.writeBigUInt64BE(BigInt(counter));
  const h = crypto.createHmac('sha1', b32dec(secret)).update(c).digest();
  const o = h[h.length - 1] & 15;
  return String((h.readUInt32BE(o) & 0x7fffffff) % 1e6).padStart(6, '0');
}
export const totpNow = (secret, t = Date.now()) => hotp(secret, Math.floor(t / 30000));
export function totpMatch(secret, code, t = Date.now()) {
  const s = Math.floor(t / 30000); code = String(code || '').replace(/\D/g, '');
  if (code.length !== 6) return null;
  for (const d of [0, -1, 1]) { if (crypto.timingSafeEqual(Buffer.from(hotp(secret, s + d)), Buffer.from(code))) return s + d; }
  return null;
}

export const clean = (s, max = 300) => String(s ?? '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, max);
export const intPos = (v, label) => { const n = Number(v); if (!Number.isInteger(n) || n <= 0) throw err(400, `${label} צריך להיות מספר שלם חיובי`); return n; };

// תאריך + שעה בשעון ישראל → חותמת זמן (כולל שעון קיץ)
export function ilTime(date, time = '12:00') {
  const guess = Date.parse(`${date}T${time}:00Z`);
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(guess)).map(p => [p.type, p.value]));
  const shown = Date.parse(`${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}:00Z`);
  return guess - (shown - guess);
}
