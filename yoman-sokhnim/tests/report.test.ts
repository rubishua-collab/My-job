import { describe, it, expect } from 'vitest';
import { calcSheet, DEFAULT_SETTINGS, type AccountInput } from '../lib/calc';
import { buildReport, formatDate } from '../lib/report';

const S = { ...DEFAULT_SETTINGS, backerName: 'דניאל' };
const a: AccountInput = {
  id: 'r',
  agent: 'רובי',
  date: '2026-12-08',
  createdAt: '2026-12-08T10:00:00Z',
  status: 'saved',
  closesMonth: false,
  losers: [{ id: 'l', player: 'יוסי', site: '50bet.net', points: 2500, multiplier: 4, commissionPct: 10 }],
  winners: [{ id: 'w', player: 'משה', amount: 500 }],
  expenses: [{ id: 'e', name: 'מונית', amount: 20 }],
  partners: [
    { name: 'רובי', pct: 50, backed: true, prevDebtManual: 10000 },
    { name: 'דניאל', pct: 50, backed: false },
  ],
};

describe('דוח', () => {
  const r = calcSheet({ settings: S, accounts: [a], subAgents: [] }).byId.r;
  it('דוח מלא כולל את כל החלקים', () => {
    const t = buildReport(a, r, S);
    expect(t).toContain('📒 חשבון רובי · 08.12.2026');
    expect(t).toContain('• יוסי (50bet.net): 2500×4 = 10,000.00 ₪ | הנחה 30% → 7,000.00 ₪ | עמלה 10% −700.00 ₪ | נטו 6,300.00 ₪');
    expect(t).toContain('סה"כ זוכים: 500.00 ₪');
    expect(t).toContain('• מונית: 20.00 ₪');
    expect(t).toContain('תוצאה נטו: 5,780.00 ₪ (רווח לבית)');
    expect(t).toContain('• רובי 50%: 2,890.00 ₪ | קיזוז מהחוב 2,890.00 ₪ | ביד 0.00 ₪ | חוב: 10,000.00 ₪ ← 7,110.00 ₪');
    expect(t).toContain('• דניאל: מקבל 5,780.00 ₪ · מביא 0.00 ₪');
  });
  it('גרסה למנהל: בלי פירוט שחקנים, רק מה שנוגע אליו', () => {
    const t = buildReport(a, r, S, { manager: 'דניאל' });
    expect(t).toContain('גרסה עבור: דניאל');
    expect(t).not.toContain('יוסי');
    expect(t).toContain('רובי 50%');
    expect(t).toContain('• דניאל: מקבל');
  });
  it('תאריך בפורמט ישראלי', () => {
    expect(formatDate('2026-12-08')).toBe('08.12.2026');
  });
});
