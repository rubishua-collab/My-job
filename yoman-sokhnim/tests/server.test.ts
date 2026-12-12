import { describe, expect, it } from 'vitest';
import { hashCode, hashToken, newCode, newToken } from '../lib/server/codes';
import { maskEmail, sessionIdOf } from '../lib/server/db';
import { codeMail } from '../lib/server/mail';

describe('קודי אימות וקישורי הזמנה', () => {
  it('קוד: תמיד 6 ספרות', () => {
    for (let i = 0; i < 500; i++) expect(newCode()).toMatch(/^\d{6}$/);
  });
  it('קישור: ייחודי וארוך', () => {
    const set = new Set(Array.from({ length: 200 }, () => newToken()));
    expect(set.size).toBe(200);
    expect(newToken().length).toBeGreaterThanOrEqual(43);
  });
  it('גיבוב הקוד תלוי במייל ובמטרה (קוד כניסה לא עובד להפעלה)', () => {
    const a = hashCode('123456', 'A@x.com', 'login');
    expect(a).toBe(hashCode('123456', 'a@x.com', 'login'));
    expect(a).not.toBe(hashCode('123456', 'a@x.com', 'activate'));
    expect(a).not.toBe(hashCode('123456', 'b@x.com', 'login'));
    expect(a).not.toContain('123456');
  });
  it('גיבוב קישור לא מכיל את הקישור', () => {
    const t = newToken();
    expect(hashToken(t)).not.toContain(t);
    expect(hashToken(t)).toBe(hashToken(t));
  });
  it('מייל מוסתר', () => {
    expect(maskEmail('rubishua@gmail.com')).toBe('ru******@gmail.com');
    expect(maskEmail('a@b.co')).toBe('a**@b.co');
  });
  it('מזהה חיבור מתוך טוקן', () => {
    const p = Buffer.from(JSON.stringify({ session_id: 'abc' })).toString('base64url');
    expect(sessionIdOf(`x.${p}.y`)).toBe('abc');
    expect(sessionIdOf('garbage')).toBeNull();
  });
  it('מייל הקוד בעברית וכולל את הקוד', () => {
    const m = codeMail('042137', 'login');
    expect(m.subject).toContain('042137');
    expect(m.html).toContain('dir="rtl"');
    expect(m.text).toContain('5 דקות');
  });
});
