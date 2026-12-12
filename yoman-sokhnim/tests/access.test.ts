import { describe, expect, it } from 'vitest';
import { PERMS, can, type Access } from '../lib/access';

const base: Access = { isOwner: false, ownerAccount: false, sessionOk: true, active: true, status: 'active', role: 'agent', fullName: 'x', sheets: {}, idleMinutes: 60, otpEnforced: true, notifyOff: [] };

describe('הרשאות', () => {
  it('יש בדיוק 18 הרשאות, בלי כפילויות', () => {
    expect(PERMS.length).toBe(18);
    expect(new Set(PERMS.map((p) => p[0])).size).toBe(18);
  });
  it('ברירת מחדל: הכול חסום', () => {
    for (const [p] of PERMS) expect(can(base, 's1', p)).toBe(false);
    expect(can(null, 's1', 'view')).toBe(false);
  });
  it('המנהל הראשי – תמיד מותר', () => {
    expect(can({ ...base, isOwner: true }, 'any', 'delete')).toBe(true);
  });
  it('הרשאה רק לדף שאושר, ורק להרשאה שאושרה', () => {
    const a = { ...base, sheets: { s1: { view: true } } };
    expect(can(a, 's1', 'view')).toBe(true);
    expect(can(a, 's1', 'edit')).toBe(false);
    expect(can(a, 's2', 'view')).toBe(false);
  });
  it('משתמש חסום/ממתין – אין כלום גם אם יש הרשאות', () => {
    const a = { ...base, active: false, status: 'blocked', sheets: { s1: { view: true } } };
    expect(can(a, 's1', 'view')).toBe(false);
  });
});
